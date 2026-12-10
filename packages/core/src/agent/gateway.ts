import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import { canonicalJson } from '../pack/canonical.ts';
import { abortable } from '../mcp/remote-http.ts';
import type { ToolCall, ToolResult } from '../connectors/types.ts';
import type { InstalledPluginView } from '../plugin/api.ts';
import { describeCall, estimateMilliwon, summarizeInput } from './plan.ts';
import type { ApprovalRequest, AssignedCallContext, BudgetSnapshot, CallContext, CheckedResource,
  CreditPort, RunRecord, ToolGateway, ToolGatewayDeps, ToolHandler } from './types.ts';

const costRank = { subscription: 0, external: 1, credit: 2 };
const approvalWindow = 10 * 60_000;
const emptyBudget = (): BudgetSnapshot => ({ steps: 0, inputTokens: 0, repeats: 0, milliwon: 0 });
function newRun(runId: string, deadline: number) {
  const record: RunRecord = { runId, steps: [], approvals: [], skipped: [], budgetBefore: emptyBudget(), budgetAfter: emptyBudget() };
  return { record, deadline, sequence: 0, reserved: 0, spentMilliwon: 0, used: new Set<string>(),
    caps: new Map<string, number>(), approvedCalls: new Set<string>(), calls: new Map<string, number>() };
}

export function timedSignal(parent: AbortSignal, remaining: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(0, remaining));
  if (remaining <= 0) controller.abort();
  return { signal: AbortSignal.any([parent, controller.signal]), close: () => clearTimeout(timer) };
}

async function approvalReply(deps: ToolGatewayDeps, req: ApprovalRequest, signal: AbortSignal) {
  const wait = timedSignal(signal, req.expiresAt - deps.now());
  try {
    const reply = await abortable(wait.signal, () => deps.approvals.request(req, wait.signal));
    if (signal.aborted) return 'aborted';
    if (deps.now() >= req.expiresAt || reply === 'timeout') return 'timeout';
    return reply.requestId === req.id && reply.decision === 'approve' ? reply : 'deny';
  } catch {
    if (signal.aborted) return 'aborted';
    return wait.signal.aborted ? 'timeout' : 'error';
  } finally { wait.close(); }
}

async function checkTargets(deps: ToolGatewayDeps, plugin: InstalledPluginView, handler: ToolHandler, input: unknown) {
  if (!handler.resources) return;
  const targets: CheckedResource[] = [];
  for (const resource of handler.resources(input)) {
    if (resource.kind === 'fs') {
      const verdict = deps.checkFs(plugin.granted, resource.scope, resource.path);
      if (!verdict.ok || !verdict.path) return;
      targets.push({ kind: 'fs', path: verdict.path });
    } else if (resource.kind === 'net') {
      const verdict = await deps.checkNet(plugin.granted, resource.url);
      if (!verdict.ok || !verdict.url || !verdict.address) return;
      targets.push({ kind: 'net', url: verdict.url, address: verdict.address });
    } else return;
  }
  return targets;
}

export function createToolGateway(deps: ToolGatewayDeps): ToolGateway {
  for (const handler of deps.handlers.values()) {
    if (!handler.resources) throw new EngineMessageError('missingHostResourceDeclarationFor', { name: handler.spec.name });
  }
  const runs = new Map<string, ReturnType<typeof newRun>>();
  type Ticket = { ctx: CallContext<AssignedCallContext['connection']>; tool: string; approvedCap: number; cost?: string };
  const issued = new WeakMap<AssignedCallContext, Ticket>();
  function state(runId: string) {
    let run = runs.get(runId);
    if (!run) { run = newRun(runId, deps.now() + deps.budget.deadlineMs); runs.set(runId, run); }
    return run;
  }
  function currentPlugin(plugin: InstalledPluginView) {
    return deps.plugins ? deps.plugins().find(p => p.id === plugin.id) : plugin;
  }
  function allowed(plugin: InstalledPluginView, handler: ToolHandler) {
    return handler.spec.pluginId === plugin.id && costRank[handler.spec.cost] <= costRank[plugin.granted.cost];
  }
  function canRun(plugin: InstalledPluginView, connection: AssignedCallContext['connection']) {
    return (!plugin.granted.adult || connection === 'grok') && deps.connection.canRun(plugin.id, connection) && deps.entitlements.has(plugin.id);
  }
  function allocate(runId: string, plannedStep?: string) {
    const callSeq = ++state(runId).sequence;
    const stepId = plannedStep ?? `off-plan-${callSeq}`;
    return { runId, stepId, callSeq, idempotencyKey: `${runId}:${stepId}:${callSeq}` as const };
  }
  function assignStep(ctx: Ticket['ctx'], tool: string): AssignedCallContext {
    if (ctx.plan.runId !== ctx.runId) throw new EngineMessageError('planBelongsToADifferentRun');
    const run = state(ctx.runId);
    const step = ctx.plan.steps.find(s => s.pluginId === ctx.plugin.id && s.tool === tool && !run.used.has(s.stepId));
    if (step) run.used.add(step.stepId);
    const assigned = Object.freeze({ ...ctx, ...allocate(ctx.runId, step?.stepId) });
    const approvedCap = step && ctx.plan.approvedSteps.has(`${step.stepId}:${tool}`) ? Math.round(step.estimateKrw * 1000) : -1;
    issued.set(assigned, { ctx: assigned, tool, approvedCap, cost: step?.cost });
    return assigned;
  }

  async function dispatch(ctx: ReturnType<typeof allocate>, call: ToolCall, parent: AbortSignal, ticket?: Ticket, denial = 'unavailable_tool'): Promise<ToolResult> {
    const result = (status: ToolResult['status'], content: string): ToolResult =>
      ({ toolCallId: call.id, name: call.name, status, content, isError: status !== 'ok' });
    const run = state(ctx.runId);
    const { record } = run;
    const budget = record.budgetAfter;
    const { stepId, callSeq, idempotencyKey } = ctx;
    const deadline = timedSignal(parent, run.deadline - deps.now());
    const { signal } = deadline;
    function end(status: ToolResult['status'], content: string, costMilliwon?: number, chargedCredits?: number) {
      record.steps.push({ stepId, callSeq, idempotencyKey, tool: call.name, status, costMilliwon,
        ...(chargedCredits !== undefined && { chargedCredits }) });
      if (status === 'skipped' || status === 'denied') record.skipped.push({ stepId, tool: call.name, reason: content, at: deps.now() });
      return result(status, content);
    }
    const stopped = () => signal.aborted || !!record.stop || deps.now() >= run.deadline;
    let reserved = 0;
    let release: { port: CreditPort; holdId: string } | undefined;
    try {
      if (stopped()) return end('skipped', 'aborted');
      if (budget.steps >= deps.budget.maxSteps) {
        record.stop = 'max_steps';
        return end('skipped', record.stop);
      }
      budget.steps++;
      const input: unknown = structuredClone(call.input);
      const key = canonicalJson([ticket?.ctx.plugin.id ?? null, call.name, input]);
      const repeats = (run.calls.get(key) ?? 0) + 1;
      run.calls.set(key, repeats);
      budget.repeats = repeats;
      if (repeats >= deps.budget.maxRepeat) {
        record.stop = 'repeat';
        return end('skipped', record.stop);
      }
      if (!ticket || ticket.tool !== call.name) return end('denied', denial);
      const handler = deps.handlers.get(call.name);
      const plugin = currentPlugin(ticket.ctx.plugin);
      if (!plugin || !handler || handler.spec.name !== call.name || !allowed(plugin, handler) || !canRun(plugin, ticket.ctx.connection)) return end('denied', 'permission');
      const permissionSnapshot = canonicalJson(plugin);
      const { cost } = handler.spec;
      const serverBilled = ticket.ctx.connection === 'oc-hosted' && plugin.trust === 'builtin' && deps.serverBilledHandler === handler;
      const credits = cost === 'credit' && !serverBilled ? deps.credits : undefined;
      if (cost === 'credit' && !serverBilled && !credits) return end('skipped', 'credit_unavailable');
      const estimate = estimateMilliwon(handler, input);
      const cap = Math.min(deps.budget.capMilliwon ?? Infinity, Number.MAX_SAFE_INTEGER);
      const committed = run.spentMilliwon + estimate;
      if (!Number.isSafeInteger(committed) || committed > cap) {
        record.stop = 'error';
        return end('skipped', 'cost_budget');
      }
      if (run.reserved > cap - committed) return end('skipped', 'cost_budget');
      run.reserved += estimate;
      reserved = estimate;
      const check = () => abortable(signal, () => checkTargets(deps, plugin, handler, input));
      let targets = await check();
      if (!targets) return end('denied', 'resource');
      if (stopped()) return end('skipped', 'aborted');
      const capKey = JSON.stringify([plugin.id, call.name, cost]);
      const planned = ticket.cost === cost && estimate <= ticket.approvedCap;
      // write/delete 도구는 계획 승인·비용 등급과 무관하게 실행 직전 실제 인자를 보여 주고 확인받는다.
      const effectKey = canonicalJson([plugin.id, call.name, input]);
      // 내장(builtin) 플러그인의 write 는 사용자가 계획을 승인한 자사 코드의 생성 호출이라 제외한다. delete 는 내장이어도 묻는다.
      const exempt = handler.spec.effect === 'read' || handler.confirmsEffectItself === true || (handler.spec.effect === 'write' && plugin.trust === 'builtin');
      const needsEffect = !exempt && !run.approvedCalls.has(effectKey);
      if (cost !== 'subscription' && !planned && estimate > (run.caps.get(capKey) ?? -1)) {
        const req: ApprovalRequest = { id: idempotencyKey, runId: ctx.runId, stepId, pluginId: plugin.id, tool: call.name,
          inputSummary: needsEffect ? describeCall(call.name, input, targets) : summarizeInput(handler.spec, input, undefined, targets), cost, ...(needsEffect && { effect: handler.spec.effect }), estimateKrw: estimate / 1000, capMilliwon: estimate,
          reason: ticket.cost && ticket.approvedCap < 0 ? 'plan' : 'off_plan', expiresAt: deps.now() + approvalWindow };
        const reply = await approvalReply(deps, req, signal);
        const decision = typeof reply === 'string' ? reply : 'approve';
        record.approvals.push({ requestId: req.id, stepId, decision, at: deps.now() });
        if (typeof reply === 'string') return end('skipped', reply);
        targets = await check();
        if (!targets) return end('denied', 'resource');
        if (reply.rememberForRun) run.caps.set(capKey, estimate);
        if (needsEffect) run.approvedCalls.add(effectKey);
      } else if (needsEffect) {
        const req: ApprovalRequest = { id: idempotencyKey, runId: ctx.runId, stepId, pluginId: plugin.id, tool: call.name,
          inputSummary: describeCall(call.name, input, targets), cost, effect: handler.spec.effect, reason: 'effect',
          expiresAt: deps.now() + approvalWindow };
        const reply = await approvalReply(deps, req, signal);
        const decision = typeof reply === 'string' ? reply : 'approve';
        record.approvals.push({ requestId: req.id, stepId, decision, at: deps.now() });
        if (typeof reply === 'string') return end('skipped', reply);
        targets = await check();
        if (!targets) return end('denied', 'resource');
        run.approvedCalls.add(effectKey);
      }
      const stillAllowed = () => {
        const latest = currentPlugin(ticket.ctx.plugin);
        return latest && canonicalJson(latest) === permissionSnapshot && canRun(latest, ticket.ctx.connection)
          && deps.handlers.get(call.name) === handler && handler.spec.cost === cost && estimateMilliwon(handler, input) <= estimate;
      };
      if (stopped() || !stillAllowed()) return end('skipped', 'unavailable');
      if (credits) {
        const held = await abortable(signal, () => credits.hold({
          idempotencyKey, pluginId: handler.billingPluginId ?? plugin.id, tool: call.name, estimateKrw: estimate / 1000,
          ...(deps.model && { model: deps.model }),
        })).catch(() => undefined);
        if (!held) { record.stop = 'error'; return end('error', 'hold_failed'); }
        if (!held.ok) return end('skipped', 'insufficient_credit');
        release = { port: credits, holdId: held.holdId };
        if (!Number.isFinite(held.amountKrw) || held.amountKrw < 0 || held.amountKrw > estimate / 1000) return end('skipped', 'hold_exceeds_cap');
        if (held.amountKrw < estimate / 1000) return end('skipped', 'insufficient_credit');
        targets = await check();
        if (!targets) return end('denied', 'resource');
      }
      if (stopped() || !stillAllowed()) return end('skipped', 'unavailable');
      const checked = targets;
      const output = await abortable(signal, () => release
        ? handler.run(input, signal, checked, release.holdId)
        : handler.run(input, signal, checked));
      if (stopped()) { record.stop ??= 'aborted'; return end('skipped', record.stop); }
      if (output.isError) return end('error', output.content);
      const actual = output.costMilliwon ?? estimate;
      if (!Number.isSafeInteger(actual) || actual < 0 || actual > estimate) {
        record.stop = 'error';
        return end('error', 'invalid_actual_cost');
      }
      if (release) {
        const { port, holdId } = release;
        release = undefined;
        const captured = await abortable(signal, () => port.capture({ holdId, actualCostMilliwon: actual })).catch(() => undefined);
        if (!captured?.ok) {
          record.stop = 'error';
          return end('error', 'capture_failed', actual);
        }
      }
      budget.milliwon += actual;
      run.spentMilliwon += cost === 'credit' ? estimate : actual;
      return end('ok', output.content, actual, cost === 'credit' ? estimate / 1000 : undefined);
    } catch {
      if (signal.aborted) { record.stop ??= 'aborted'; return end('skipped', 'aborted'); }
      return end('error', 'tool_failed');
    } finally {
      deadline.close();
      run.reserved -= reserved;
      if (release) {
        const { port, holdId } = release;
        try { if (!(await abortable(AbortSignal.timeout(30_000), () => port.release({ holdId }))).ok) record.stop = 'error'; }
        catch { record.stop = 'error'; }
      }
    }
  }
  return {
    plugins: deps.plugins,
    tools({ plugin, connection }) {
      const current = currentPlugin(plugin);
      if (!current || !(connection ? canRun(current, connection) : !current.granted.adult && deps.entitlements.has(current.id))) return [];
      return [...deps.handlers.values()].filter(h => allowed(current, h)).map(h => h.spec);
    },
    assignStep,
    call(ctx, call, signal) {
      const ticket = issued.get(ctx);
      issued.delete(ctx);
      return dispatch(ticket ? ctx : allocate(ctx.runId), call, signal, ticket, 'invalid_assignment');
    },
    rejectCall(runId, call, signal) { return dispatch(allocate(runId), call, signal); },
    remainingMs(runId) { return Math.max(0, state(runId).deadline - deps.now()); },
    admitInput(runId, tokens) {
      const run = state(runId);
      const budget = run.record.budgetAfter;
      if (run.record.stop) return run.record.stop;
      if (deps.now() >= run.deadline) return 'aborted';
      if (budget.inputTokens + tokens > deps.budget.maxInputTokens) return 'token_budget';
      budget.inputTokens += tokens;
    },
    finish(runId, stop, error) {
      const run = state(runId);
      run.record.stop ??= stop;
      if (error) run.record.connectorError = error;
      run.caps.clear();
      run.approvedCalls.clear();
      run.calls.clear();
      return structuredClone(run.record);
    },
    forget(runId) { if (runs.get(runId)?.record.stop) runs.delete(runId); },
    log(runId) { return structuredClone((runs.get(runId) ?? newRun(runId, 0)).record); },
  };
}

import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { resolveHostAddresses } from '@opencharacter/node/studio';
import type { createManagement } from './plugin-management.ts';
import {
  approvePlan, canonicalJson, checkFs, checkNet, createLoopExecutor, createPlan, createToolGateway,
  type ApprovalResponse, type Connector, type CreditPort, type Executor, type InstalledPlugin, type Plan,
  type PluginApi, type RunEvent, type ToolGateway, type ToolHandler,
} from '@opencharacter/core/studio';

/** 계획 비용을 현금 몫과 크레딧 몫으로 나눈다(본 앱은 비공개 계산을 끼운다). */
export type PlanCosts = (plans: readonly Plan[]) => { krw: number; credits?: number };
/** 크레딧 몫 계산이 없는 빌드(Studio 단독, 무료만): 계획 예상 비용 전체를 현금 상한으로 본다. */
const totalCost: PlanCosts = plans => ({ krw: plans.reduce((sum, plan) => sum + Math.round(plan.estimateTotalKrw * 1000), 0) / 1000 });

export interface Prepared {
  imageProjectId?: string;
  checkChat?(): Promise<void>;
  plugin: InstalledPlugin;
  handlers: Map<string, ToolHandler>;
  model: string;
  billing?: 'subscription' | 'personal-api';
  connector?: Connector | Executor;
  system: string;
  proposals: { tool: string; input: unknown }[];
  execute?(gateway: ToolGateway, plan: ReturnType<typeof approvePlan>, signal: AbortSignal): Promise<{ content: string; isError?: boolean; status: string; previewDataUrl?: string }>;
}
type Input = Parameters<PluginApi['plan']>[0];
type Event = RunEvent & { runId: string };
const maxToolCalls = 8;
function runAllowance(p: Prepared, input: Input, plan: Plan, planCosts: PlanCosts) {
  const builtin = p.plugin.trust === 'builtin';
  const image = input.imageTool ?? (builtin && plan.steps.find(s =>
    ['scene_image', 'cover', 'webtoon_cover', 'webtoon_cover_credit'].includes(s.tool ?? ''))?.tool);
  const textRun = ['skill', 'chat'].includes(p.plugin.kind) && !image && !['bgm', 'voice'].includes(p.plugin.id);
  let model = p.model || input.connection;
  let quantity = p.execute ? desktopMessages('oneRun') : desktopMessages('toolLimit', { count: maxToolCalls });
  if (image) {
    model = input.imageTool || (image === 'webtoon_cover_credit' ? p.model || desktopMessages('geminiHostedCover') : desktopMessages('codexImage'));
    quantity = desktopMessages('upToOneImage');
  } else if (builtin && p.plugin.id === 'bgm') {
    model = 'Suno';
    quantity = desktopMessages('upToOneMusicTrack');
  } else if (builtin && p.plugin.id === 'voice') {
    model = 'ElevenLabs';
  } else if (p.execute && textRun) {
    quantity = desktopMessages('oneTextCheck');
  }
  const { krw, credits } = planCosts([plan]);
  return { image, textRun, run: { model, quantity, ...(textRun && p.billing && {billing:p.billing}),
    capKrw: krw, ...(credits !== undefined && { capCredits: credits }) } };
}
export function desktopRuns(home: string, prepare: (input: Input) => Promise<Prepared>,
  current: (id: string) => InstalledPlugin | undefined, credits?: CreditPort,
  reauthorize?: (id: string) => Promise<InstalledPlugin>, management?: ReturnType<typeof createManagement>, planCosts: PlanCosts = totalCost) {
  const pending = new Map<string, { plan: Plan; input: Input; prepared: Prepared }>();
  const active = new Map<string, AbortController>();
  const answers = new Map<string, (r: ApprovalResponse) => void>();
  const listeners = new Set<(event: Event) => void>();
  function emit(runId: string, event: RunEvent) { for (const fn of listeners) fn({ ...event, runId }); }
  const api: Pick<PluginApi, 'plan' | 'run' | 'cancel' | 'answerApproval' | 'onEvent'> = {
    async plan(input) {
      if (!input.text.trim() || input.text.length > 64_000 || !Array.isArray(input.refs) || input.refs.length > 32) throw new Error(desktopMessages('checkTheRequestedTaskScope'));
      const prepared = await prepare(input);
      const plan = createPlan(randomUUID(), input.text, prepared.proposals, prepared.handlers);
      if (!plan.steps.length && prepared.execute) plan.steps.push({stepId:'text',pluginId:prepared.plugin.id,
        summary:input.text, cost:prepared.billing === 'personal-api' ? 'external' : 'subscription',estimateKrw:0});
      const oldest = pending.keys().next().value;
      if (pending.size >= 32 && oldest) pending.delete(oldest);
      pending.set(plan.runId, { plan, input, prepared });
      return structuredClone(plan);
    },
    async run(submitted, selected) {
      const { runId } = submitted;
      const saved = pending.get(runId);
      if (!saved || active.size || !Array.isArray(selected) || !selected.every(id => typeof id === 'string')) throw new Error(desktopMessages('createANewExecutionPlan'));
      pending.delete(runId);
      const { prepared: p, input } = saved;
      const plan = approvePlan(saved.plan, selected, Date.now());
      const { image, textRun, run } = runAllowance(p, input, plan, planCosts);
      const controller = new AbortController();
      const plugins = () => {
        const entry = current(p.plugin.id);
        return entry?.enabled && entry.installedAt === p.plugin.installedAt &&
          canonicalJson(entry.remoteMcp ?? null) === canonicalJson(p.plugin.remoteMcp ?? null) &&
          canonicalJson(entry.granted) === canonicalJson(p.plugin.granted) ? [entry] : [];
      };
      const handlers = new Map<string, ToolHandler>();
      async function authorize() {
        await reauthorize?.(p.plugin.id);
        await p.checkChat?.();
      }
      for (const [name, handler] of p.handlers) handlers.set(name, { ...handler, async run(args, signal, targets, holdId) {
        await authorize();
        signal.throwIfAborted();
        if (!plugins().length) throw new Error(desktopMessages('pluginPermissionsChanged'));
        management?.log(p.plugin.id, name + desktopMessages('requested'));
        const result = await (holdId === undefined ? handler.run(args, signal, targets) : handler.run(args, signal, targets, holdId));
        management?.log(p.plugin.id, name + (result.isError ? desktopMessages('error') : desktopMessages('complete')));
        return result;
      } });
      const gateway = createToolGateway({
        plugins, handlers, credits, model: p.model, now: Date.now,
        budget: { maxSteps: maxToolCalls, maxRepeat: 3, maxInputTokens: 200_000, deadlineMs: 900_000,
          ...(management && { capMilliwon: Math.round(plan.estimateTotalKrw * 1000) }) },
        checkFs: (perms, scope, path) => checkFs(perms, scope, path, {
          roots: { refs: join(home, 'refs'), plugin: p.plugin.dir, pack: join(home, 'packs', p.imageProjectId ?? '') }, realpath: realpathSync, lstat: path => !!lstatSync(path, { throwIfNoEntry: false }),
        }),
        checkNet: (perms, url) => checkNet(perms, url, { resolveHost: resolveHostAddresses }),
        entitlements: { has: id => plugins().some(entry => entry.id === id) },
        connection: { canRun: (_id, provider) => input.connection === provider },
        approvals: { request: (req, signal) => new Promise(resolve => {
          const abort = () => { answers.delete(req.id); resolve('timeout'); };
          if (signal.aborted) return abort();
          signal.addEventListener('abort', abort, { once: true });
          answers.set(req.id, res => { signal.removeEventListener('abort', abort); answers.delete(req.id); resolve(res); });
          emit(runId, { type: 'approval', request: req });
        }) },
      });
      active.set(runId, controller);
      async function execute() {
        let stop: Extract<RunEvent, { type: 'done' }>['stop'] = 'error';
        let tracked: ReturnType<NonNullable<typeof management>['running']> | undefined;
        try {
          await authorize();
          if (management) {
            await management.beforeRun(p.plugin, controller.signal, run);
            await authorize();
          }
          controller.signal.throwIfAborted();
          if (!plugins().length) throw new Error(desktopMessages('pluginHasChanged'));
          tracked = management?.running(p.plugin.id, runId);
          if (p.execute) {
            const direct: ToolGateway = { ...gateway, async call(ctx, call, signal) {
              const result = await gateway.call(ctx, call, signal);
              emit(runId, { type: 'tool', call, result });
              return result;
            } };
            const result = await p.execute(direct, plan, controller.signal);
            if (!result.isError) emit(runId, { type: 'text', delta: result.content, ...(result.previewDataUrl && { previewDataUrl: result.previewDataUrl }) });
            stop = !result.isError && result.status === 'ok' ? 'completed' : 'error';
          } else {
            if (!p.connector) throw new Error(desktopMessages('anExecutionConnectionIsRequired'));
            const executor = 'kind' in p.connector ? p.connector : createLoopExecutor(p.connector);
            for await (const event of executor.run({ plan, gateway, model: p.model, system: p.system,
              messages: [{ role: 'user', content: input.text }] }, controller.signal)) {
              if (event.type === 'done') stop = event.stop;
              else emit(runId, event);
            }
          }
        } finally {
          tracked?.close();
          if (controller.signal.aborted) stop = 'aborted';
          const record = gateway.finish!(runId, stop);
          try {
            const path = join(home, 'plugins', 'runs');
            await mkdir(path, { recursive: true, mode: 0o700 });
            const savedRecord = { ...record, at: Date.now(), pluginId: p.plugin.id,
              subscriptionText: textRun && p.billing === 'subscription' && p.plugin.granted.cost === 'subscription',
              ...(image && p.handlers.get(image)?.spec.cost === 'subscription' && { subscriptionImageTool: image }) };
            await writeFile(join(path, runId + '.json'), JSON.stringify(savedRecord), { mode: 0o600, flag: 'wx' });
          } catch { stop = 'error'; }
          active.delete(runId);
          emit(runId, { type: 'done', stop: stop === 'error' ? stop : record.stop ?? stop, record });
          gateway.forget?.(runId);
        }
      }
      void execute().catch(() => {});
      return { runId };
    },
    async answerApproval(res) {
      const answer = answers.get(res.requestId);
      if (!answer || !['approve', 'deny'].includes(res.decision)) throw new Error(desktopMessages('approvalIsExpiredOrInvalid'));
      answer({ requestId: res.requestId, decision: res.decision, rememberForRun: res.rememberForRun === true });
    },
    async cancel(id) { active.get(id)?.abort(); pending.delete(id); },
    onEvent(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
  return { ...api, close() { pending.clear(); for (const c of active.values()) c.abort(); listeners.clear(); } };
}

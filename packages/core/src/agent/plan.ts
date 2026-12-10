import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import type { ToolSpec } from '../connectors/types.ts';
import type { ApprovedPlan, ApprovedStepKey, CheckedResource, InputSummaryPolicy, Plan, ToolHandler } from './types.ts';

export function estimateMilliwon(handler: ToolHandler, input: unknown): number {
  const estimate = handler.estimateMilliwon(input);
  if (!Number.isSafeInteger(estimate) || estimate < 0) throw new EngineMessageError('invalidToolEstimate');
  return estimate;
}

/** Only tool selection and arguments come from the planner. */
export function createPlan(runId: string, goal: string, proposals: readonly { tool: string; input: unknown }[],
  handlers: ReadonlyMap<string, ToolHandler>): Plan {
  const steps = proposals.map(({ tool, input }, i) => {
    const handler = handlers.get(tool);
    if (!handler || handler.spec.name !== tool) throw new EngineMessageError('unknownPlanTool');
    const { pluginId, description, cost } = handler.spec;
    return { stepId: `step-${i + 1}`, pluginId, tool, summary: description, cost, estimateKrw: estimateMilliwon(handler, input) / 1000 };
  });
  return { runId, goal, steps, estimateTotalKrw: steps.reduce((total, step) => total + step.estimateKrw, 0) };
}

/** The host supplies its stored plan. The UI supplies only selected step IDs. */
export function approvePlan(plan: Plan, selected: readonly string[], approvedAt: number): ApprovedPlan {
  const approvedSteps = new Set<ApprovedStepKey>();
  for (const { stepId, tool } of plan.steps) {
    if (tool && selected.includes(stepId)) approvedSteps.add(`${stepId}:${tool}`);
  }
  return { ...structuredClone(plan), approvedSteps, approvedAt };
}

export function summarizeInput(spec: ToolSpec, input: unknown, policy: InputSummaryPolicy = { maxChars: 160 }, targets: readonly CheckedResource[] = []): string {
  const fields: Record<string, unknown> = Object.create(null);
  if (input && typeof input === 'object') {
    for (const key of policy.allowedKeys ?? ['count', 'width', 'height', 'duration']) {
      if (!Object.hasOwn(input, key)) continue;
      const value: unknown = Reflect.get(input, key);
      const sensitive = /token|secret|password|credential|authorization|api.?key/i.test(key) || policy.maskKeys?.includes(key);
      fields[key] = sensitive || (typeof value === 'string' && !policy.allowedKeys) || typeof value === 'object' ? '***' : value;
    }
  }
  const destinations = targets.map(t => t.kind === 'net' ? new URL(t.url).origin : t.path.split(/[/\\]/u).at(-1));
  return [spec.name, ...destinations, JSON.stringify(fields)].join(' ').slice(0, Math.max(0, policy.maxChars));
}

const SENSITIVE_KEYS = new Set(['token', 'accesstoken', 'refreshtoken', 'idtoken', 'secret', 'clientsecret', 'apikey', 'password',
  'passwd', 'authorization', 'credential', 'credentials', 'privatekey', 'bearer']);
const isSensitiveKey = (key: string) => SENSITIVE_KEYS.has(key.toLowerCase().replace(/[_\-\s]/gu, ''));
const VALUE_CHARS = 80, MAX_KEYS = 20, MAX_ITEMS = 5, MAX_DEPTH = 3;

/** 모든 키 이름과 각 값의 앞부분이 항상 남도록 값 단위로 줄인다. */
function shorten(value: unknown, depth: number, key = ''): unknown {
  if (isSensitiveKey(key)) return '***';
  if (typeof value === 'string') return value.length > VALUE_CHARS ? `${value.slice(0, 40)}…${value.slice(-39)}(+${value.length - 79})` : value;
  if (Array.isArray(value)) {
    if (depth >= MAX_DEPTH) return `[…${value.length} items]`;
    const items = value.slice(0, MAX_ITEMS).map(v => shorten(v, depth + 1));
    return value.length > MAX_ITEMS ? [...items, `…(+${value.length - MAX_ITEMS})`] : items;
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    if (depth >= MAX_DEPTH) return `{…keys: ${keys.slice(0, MAX_KEYS).join(',')}}`;
    const out: Record<string, unknown> = Object.create(null);
    for (const k of keys.slice(0, MAX_KEYS)) out[k] = shorten(Reflect.get(value, k), depth + 1, k);
    if (keys.length > MAX_KEYS) out['…'] = `+${keys.length - MAX_KEYS} keys: ${keys.slice(MAX_KEYS).join(',').slice(0, VALUE_CHARS)}`;
    return out;
  }
  return value;
}

/** 승인 화면용: 정규화한 실제 인자(민감 키 정확 일치만 가림, 값 단위로 줄여 모든 키가 보이게). */
export function describeCall(tool: string, input: unknown, targets: readonly CheckedResource[] = [], maxChars = 1200): string {
  const destinations = targets.map(t => t.kind === 'net' ? new URL(t.url).origin : t.path);
  const json = JSON.stringify(shorten(input, 0)) ?? 'null';
  const keys = input && typeof input === 'object' && !Array.isArray(input) ? Object.keys(input).sort() : [];
  const body = json.length > maxChars ? `${json.slice(0, maxChars)}…(+${json.length - maxChars}) keys: ${keys.join(',').slice(0, 300)}` : json;
  return [tool, ...destinations, body].join(' ');
}

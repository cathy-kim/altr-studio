import type { ChatMessage, ErrorKind, ToolCall, ToolResult, ToolSpec } from '../connectors/types.ts';
import type { ProviderId } from '@brnd-corp/altr-pack';
import type { InstalledPluginView } from '../plugin/api.ts';
import type { CostClass, PluginPermissions, ToolEffect } from '@brnd-corp/altr-plugin-api';

export interface PlanStep { stepId: string; pluginId: string; tool?: string; summary: string; cost: CostClass; estimateKrw: number }
export interface BillingAccount { method:string; balance:number; unit:string; asOf:number }
export interface Plan { runId: string; goal: string; steps: PlanStep[]; estimateTotalKrw: number; billing?: Record<string,BillingAccount> }
export type ApprovedStepId = PlanStep['stepId'];
export type ApprovedStepKey = `${string}:${string}`;
export interface ApprovedPlan extends Plan { approvedSteps: Set<ApprovedStepKey>; approvedAt: number }
export type ToolConnection = ProviderId | 'oc-hosted';
export interface CallContext<C extends ToolConnection = ProviderId> { runId: string; plugin: InstalledPluginView; plan: ApprovedPlan; connection: C }
export interface AssignedCallContext extends CallContext<ToolConnection> { stepId: ApprovedStepId; callSeq: number; idempotencyKey: `${string}:${string}:${number}` }
export type ToolResource = { kind: 'fs'; scope: string; path: string } | { kind: 'net'; url: string };
export type CheckedResource = { kind: 'fs'; path: string } | { kind: 'net'; url: string; address: string };
export interface ToolHandler {
  spec: ToolSpec;
  billingPluginId?: string;
  /** 호스트가 실행 안에서 정확한 대상(경로 등)으로 직접 사용자 확인을 받는 도구는 게이트의 effect 확인을 겹쳐 묻지 않는다. */
  confirmsEffectItself?: true;
  /** 호스트 등록 시 모든 파일·네트워크 대상을 선언한다. 자원이 없으면 빈 배열을 반환한다. */
  resources?(input: unknown): readonly ToolResource[];
  estimateMilliwon(input: unknown): number;
  /** 파일·네트워크 I/O에는 검사된 실제 경로 또는 URL과 고정된 주소를 사용한다. */
  run(input: unknown, signal: AbortSignal, targets?: readonly CheckedResource[], holdId?: string): Promise<{ content: string; isError?: boolean; costMilliwon?: number }>;
}
export type SpawnLike = (bin: string, args: string[], options?: { cwd?: string; env?: Record<string, string> }) => unknown;
export type BridgeFactory = (runId: string) => unknown;
export interface ApprovalRequest {
  id: string;
  runId: string;
  stepId: string;
  pluginId: string;
  tool: string;
  inputSummary: string;
  cost: CostClass;
  estimateKrw?: number;
  capMilliwon?: number;
  /** 'effect': 계획·비용 승인과 별개로, write/delete 도구의 실제 인자를 확인받는 요청 */
  reason: 'plan' | 'off_plan' | 'effect';
  effect?: ToolEffect;
  expiresAt: number;
}
export type ApprovalResponse = { requestId: string; decision: 'approve' | 'deny'; rememberForRun?: boolean };
export interface ApprovalPort { request(req: ApprovalRequest, signal: AbortSignal): Promise<ApprovalResponse | 'timeout'> }
export interface BudgetPolicy { maxSteps: number; maxInputTokens: number; maxRepeat: number; deadlineMs: number; capMilliwon?: number }
export interface FsVerdict { ok: boolean; path?: string; reason?: string }
export interface NetVerdict { ok: boolean; url?: string; address?: string; reason?: string }
export interface EntitlementPort { has(pluginId: string): boolean }
export interface ConnectionPolicy { canRun(pluginId: string, connection: ToolConnection): boolean }
export interface CreditPort {
  hold(req: { idempotencyKey: `${string}:${string}:${number}`; pluginId: string; tool: string; estimateKrw?: number; model?: string }): Promise<{ ok: true; holdId: string; amountKrw: number } | { ok: false; code: 402 }>;
  capture(req: { holdId: string; actualCostMilliwon: number }): Promise<{ ok: true; balance: number } | { ok: false; code: 409 }>;
  release(req: { holdId: string }): Promise<{ ok: true; balance: number } | { ok: false; code: 409 }>;
}
export interface ToolGatewayDeps {
  plugins?: () => readonly InstalledPluginView[];
  handlers: Map<string, ToolHandler>;
  approvals: ApprovalPort;
  credits?: CreditPort;
  model?: string;
  serverBilledHandler?: ToolHandler;
  checkFs: (granted: PluginPermissions, scope: string, path: string) => FsVerdict;
  checkNet: (granted: PluginPermissions, url: string) => Promise<NetVerdict>;
  entitlements: EntitlementPort;
  connection: ConnectionPolicy;
  now: () => number;
  budget: BudgetPolicy;
}
export interface ToolGateway {
  plugins?: () => readonly InstalledPluginView[];
  remainingMs?(runId: string): number;
  rejectCall?(runId: string, call: ToolCall, signal: AbortSignal): Promise<ToolResult>;
  admitInput?(runId: string, tokens: number): StopReason | undefined;
  finish?(runId: string, stop: StopReason, error?: RunRecord['connectorError']): RunRecord;
  forget?(runId: string): void;
  tools(ctx: Pick<CallContext, 'runId' | 'plugin'> & Partial<Pick<CallContext, 'connection'>>): ToolSpec[];
  assignStep(ctx: CallContext<ToolConnection>, tool: string): AssignedCallContext;
  call(ctx: AssignedCallContext, call: ToolCall, signal: AbortSignal): Promise<ToolResult>;
  log(runId: string): RunRecord;
}
export interface BudgetSnapshot { steps: number; inputTokens: number; repeats: number; milliwon: number }
export interface ApprovalRecord { requestId: string; stepId: string; decision: 'approve' | 'deny' | 'timeout' | 'error' | 'aborted'; at: number }
export interface SkippedCall { stepId: string; tool: string; reason: string; at: number }
export interface RunStepRecord { stepId: string; callSeq: number; tool?: string; status: ToolResult['status']; costMilliwon?: number; chargedCredits?: number; idempotencyKey: `${string}:${string}:${number}` }
export interface RunRecord {
  runId: string;
  stop?: StopReason;
  connectorError?: { kind: ErrorKind; resetAt?: number };
  steps: RunStepRecord[];
  budgetBefore: BudgetSnapshot;
  budgetAfter: BudgetSnapshot;
  approvals: ApprovalRecord[];
  skipped: SkippedCall[];
}
export type RunEvent =
  | { type: 'plan'; plan: Plan }
  | { type: 'approval'; request: ApprovalRequest }
  | { type: 'text'; delta: string; previewDataUrl?: string }
  | { type: 'tool'; call: ToolCall; result: ToolResult }
  | { type: 'done'; stop: StopReason; record: RunRecord };
export type StopReason = 'completed' | 'max_steps' | 'token_budget' | 'repeat' | 'aborted' | 'error';
export interface Executor {
  kind: 'loop' | 'cli-bridge';
  run(input: { plan: ApprovedPlan; system: string; messages: ChatMessage[]; gateway: ToolGateway; model: string }, signal: AbortSignal): AsyncIterable<RunEvent>;
}
export interface InputSummaryPolicy { maxChars: number; allowedKeys?: readonly string[]; maskKeys?: readonly string[] }

import { t } from '../../i18n/index.ts';
import { STOP_LABELS } from '../../labels.ts';
import type { Plan, StopReason } from '@opencharacter/core/studio';

/** 글 고치기 답이 도착했을 때 정해져 기록에 남는다: proposed 문단 제안으로 붙음 · card 새 '고친 판' 카드 · none 어디에도 붙지 않음. */
export type ReplyOutcome = 'proposed' | 'card' | 'none';
export type ReplyIntent = { kind: 'edit-doc'; card: string; blocks: string[] } | { kind: 'edit-image'; card: string };
/** image: 실행이 팩 assets 에 저장한 그림 파일. about: 고쳐 달라고 가리킨 결과물 이름. intent: 가리켜 말한 고치기 요청. */
export interface StudioReply { id: string; goal: string; result: string; scene: string; status: string; stop?: StopReason; tools?: string[]; image?: string; about?: string; intent?: ReplyIntent; outcome?: ReplyOutcome }
// Earlier sessions persisted the Korean stop label instead of the stop reason.
const legacyStops: Readonly<Record<string, StopReason>> = {
  '실행 완료': 'completed', '실행 취소됨': 'aborted', '실행 오류': 'error',
  '단계 한도 도달': 'max_steps', '토큰 한도 도달': 'token_budget', '반복 한도 도달': 'repeat',
};
export function replyStatus(reply: StudioReply) {
  const reason = reply.stop ?? legacyStops[reply.status];
  return reason ? STOP_LABELS[reason] : reply.status;
}
export interface ProjectSession { disabled: string[]; history: StudioReply[] }
export function readSession(id: string): ProjectSession {
  try {
    const value = JSON.parse(localStorage.getItem('oc-studio:' + id) ?? '{}');
    return { disabled: Array.isArray(value.disabled) ? value.disabled.filter((s: unknown) => typeof s === 'string') : [],
      history: Array.isArray(value.history) ? value.history.filter((r: StudioReply) => r && typeof r.id === 'string' && typeof r.result === 'string') : [] };
  } catch { return { disabled: [], history: [] }; }
}
export function writeSession(id: string, data: ProjectSession) { localStorage.setItem('oc-studio:' + id, JSON.stringify(data)); }
/** 이미 저장된 실행 기록 한 건에 값을 덧붙인다(답이 도착한 뒤 정해지는 값). */
export function patchReply(projectId: string, replyId: string, patch: Partial<StudioReply>): void {
  try {
    const session = readSession(projectId);
    writeSession(projectId, { ...session, history: session.history.map(reply => reply.id === replyId ? { ...reply, ...patch } : reply) });
  } catch { /* 저장 공간이 없어도 화면은 이어 간다 */ }
}
export function planRequests(prompt: string, commands: string[], disabled: string[]) {
  const words = [...prompt.matchAll(/(?:^|\s)(\/[^\s]+)/gu)].filter(m => commands.includes(m[1]!));
  if (words.some(m => disabled.includes(m[1]!))) throw new Error(t('plugins-runs.thisToolIsTurnedOffForTheProject'));
  if (words.length > 8) throw new Error(t('plugins-runs.aPlanCanRunUpToEightTools'));
  if (words.length < 2) return [prompt];
  const intro = prompt.slice(0, words[0]!.index).trim();
  return words.map((m,i) => [prompt.slice(m.index, words[i+1]?.index).trim(), intro].filter(Boolean).join(' '));
}
export type RunExtras = Partial<Pick<StudioReply, 'stop' | 'image' | 'about' | 'intent'>>;
export function rememberRun(id: string, plan: Plan, result: string, scene: string, status: string, extras: RunExtras = {}) {
  const session = readSession(id);
  session.history = [...session.history.filter(r => r.id !== plan.runId), { id: plan.runId, goal: plan.goal, result: result.slice(0,8000), scene, status,
    ...(plan.steps.length > 0 && {tools: [...new Set(plan.steps.map(s => s.pluginId))]}), ...extras }].slice(-60);
  writeSession(id,session);
}

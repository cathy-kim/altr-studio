import { getLocale, t } from '../../../../i18n/index.ts';
import type { ChangeRecord } from '../state/chat-turns.ts';

/** A question card: the first option is the recommended one. */
export interface ChatQuestion {
  readonly title: string;
  readonly options: readonly { readonly label: string; readonly desc?: string }[];
}
/** A paid step the agent wants to run, shown on the approval card. */
export interface ApproveRequest { readonly count: number; readonly credits: number }
export type ApproveDecision = 'once' | 'always' | 'deny';
export const THINK_DEPTHS = ['fast', 'normal', 'deep'] as const;
export type ThinkDepth = (typeof THINK_DEPTHS)[number];

export interface ChatRequest {
  /** Every text this turn carries: texts applied from the queue first, then the sent text. */
  readonly input: readonly string[];
  /** Labels of the context chips sent with the turn. */
  readonly context: readonly string[];
  readonly plan: boolean;
  readonly provider: string;
  readonly depth: ThinkDepth;
  readonly signal: AbortSignal;
}
/** What a running turn can do to the chat card while it works. */
export interface ChatRunIO {
  step(label: string): void;
  /** The plan progress card: step current of total, its label, and every step's label when the runner knows them. */
  progress(current: number, total: number, label: string, steps?: readonly string[]): void;
  /** Resolves the chosen labels, or null when the writer skipped (the agent then uses its recommended answers). */
  ask(questions: readonly ChatQuestion[]): Promise<readonly string[] | null>;
  approve(request: ApproveRequest): Promise<ApproveDecision>;
}
export interface ChatResult {
  readonly answer: string;
  readonly changes?: readonly ChangeRecord[];
  readonly images?: readonly string[];
  /** The changes are a record of what the turn made (such as the creation run) and cannot be undone one by one. */
  readonly fixed?: boolean;
}
export type ChatRunner = (request: ChatRequest, io: ChatRunIO) => Promise<ChatResult>;

export interface ProviderOption { readonly id: string; readonly name: string }
export interface ThreadSummary { readonly id: string; readonly title: string; readonly when: string }
export interface ContextChip { readonly key: string; readonly label: string }
export interface ContextUsage {
  readonly used: number;
  readonly limit: number;
  /** Counted from the conversation length because the provider did not report tokens. */
  readonly estimated?: boolean;
}
/** The context window the ring measures against. */
export const CONTEXT_LIMIT = 200_000;
/** About four characters per token: the usage ring's estimate when the provider reports no tokens. */
export function estimateUsage(turns: readonly { readonly input: readonly string[]; readonly answer?: string }[]): ContextUsage {
  const chars = turns.reduce((sum, turn) => sum + turn.input.join('\n').length + (turn.answer?.length ?? 0), 0);
  return { used: Math.ceil(chars / 4), limit: CONTEXT_LIMIT, estimated: true };
}

/** A finished turn the chat opens with, such as the creation run of a new work. */
export interface SeedTurn extends ChatResult {
  readonly id: string;
  readonly input: readonly string[];
  readonly steps: readonly string[];
  readonly startedAt: number;
  readonly endedAt: number;
  readonly context?: readonly string[];
}

/** A text another panel sends through the chat, such as a canvas prompt. A new id sends again. */
export interface ChatOutbox {
  readonly id: string;
  readonly text: string;
  readonly context?: readonly string[];
  /** Send it in plan mode: the turn plans and asks before it changes anything. */
  readonly plan?: boolean;
}
export type ChatCommand = '/compact' | '/publish' | '/later';
const COMMANDS: readonly ChatCommand[] = ['/compact', '/publish', '/later'];
/** "/publish" or "/later text" as a command and the rest of the line; null for any other text. */
export function parseCommand(text: string): { readonly cmd: ChatCommand; readonly rest: string } | null {
  const [head = '', ...rest] = text.trim().split(/\s+/);
  const cmd = COMMANDS.find(c => c === head);
  return cmd ? { cmd, rest: rest.join(' ') } : null;
}

export interface SlashCommand {
  readonly cmd: string;
  readonly desc: string;
  /** Listed but not runnable yet. */
  readonly disabled?: boolean;
}
export function slashCommands(usage?: ContextUsage): readonly SlashCommand[] {
  return [
    { cmd: '/plan', desc: t('plugins-studio.v5CmdPlan') },
    { cmd: '/compact', desc: t('plugins-studio.v5CmdCompact', { percent: usagePercent(usage) }) },
    // No scheduled runner exists yet: /later stays listed but off.
    { cmd: '/later', desc: t('plugins-studio.v5CmdLater') + ' · ' + t('plugins-studio.v5CommandSoon'), disabled: true },
    { cmd: '/publish', desc: t('plugins-studio.v5CmdPublish') },
  ];
}
export const matchCommands = (commands: readonly SlashCommand[], query: string) => commands.filter(c => c.cmd.startsWith('/' + query));
export const matchMentions = (mentions: readonly string[], query: string) => {
  const q = query.toLowerCase();
  return mentions.filter(m => m.toLowerCase().includes(q));
};
/** Drops the trailing "@word" the mention popover was opened with. */
export const dropMentionQuery = (text: string) => text.replace(/(^|\s)@\S*$/, '$1');

export const usagePercent = (usage?: ContextUsage) => (usage && usage.limit > 0 ? Math.round((usage.used / usage.limit) * 100) : 0);
export const compactTokens = (n: number) => (n >= 1000 ? Math.round(n / 1000) + 'K' : String(n));

/** Minutes and seconds, or seconds alone under a minute. */
export function formatDuration(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return t('plugins-studio.v5DurationSec', { sec: s });
  return t('plugins-studio.v5DurationMinSec', { min: Math.floor(s / 60), sec: s % 60 });
}

/** "방금" within a minute, otherwise the clock time in the current locale. */
export function formatEnded(endedAt: number, now: number): string {
  if (now - endedAt < 60_000) return t('plugins-studio.v5JustNow');
  return new Date(endedAt).toLocaleTimeString(getLocale(), { hour: 'numeric', minute: '2-digit' });
}

/** What the chat keeps per turn beside the reducer state. */
export interface TurnExtra extends Partial<ChatResult> {
  readonly context: readonly string[];
  readonly stopped?: boolean;
  /** 실패가 인증 오류(키 만료·로그인 풀림)였다. 이때만 연결 관리 단추를 보인다. */
  readonly authError?: boolean;
}

export const allApplied = (changes: readonly ChangeRecord[]) => changes.every(c => c.applied);

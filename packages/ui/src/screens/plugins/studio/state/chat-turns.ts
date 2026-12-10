export type TurnStatus = 'running' | 'done' | 'error';
export interface Turn {
  readonly id: string;
  readonly input: readonly string[];
  readonly status: TurnStatus;
  readonly startedAt: number;
  readonly endedAt?: number;
  readonly steps: readonly string[];
  readonly expanded: boolean;
  readonly error?: string;
}
export interface Queued { readonly id: string; readonly text: string }
export interface ChatState {
  readonly turns: readonly Turn[];
  readonly queue: readonly Queued[];
  /** Texts pulled out of the queue with "apply now"; they lead the next turn's input. */
  readonly carry: readonly string[];
}
export type ChatAction =
  | { type: 'send'; id: string; text: string; now: number }
  | { type: 'step'; label: string }
  | { type: 'finish'; now: number }
  | { type: 'fail'; message: string; now: number }
  | { type: 'toggle'; id: string }
  | { type: 'applyNow'; id: string }
  | { type: 'removeQueued'; id: string }
  | { type: 'reset' };

export const EMPTY_CHAT: ChatState = { turns: [], queue: [], carry: [] };

const running = (s: ChatState) => s.turns.some(t => t.status === 'running');
const start = (s: ChatState, id: string, input: readonly string[], now: number): ChatState =>
  ({ ...s, turns: [...s.turns, { id, input, status: 'running', startedAt: now, steps: [], expanded: true }] });
const updateRunning = (s: ChatState, patch: (t: Turn) => Turn): ChatState =>
  ({ ...s, turns: s.turns.map(t => (t.status === 'running' ? patch(t) : t)) });

/** After a turn ends, carried texts plus the next queued text start the next turn. */
function startNext(s: ChatState, now: number): ChatState {
  const [head, ...rest] = s.queue;
  if (!head && s.carry.length === 0) return s;
  const input = head ? [...s.carry, head.text] : s.carry;
  return start({ ...s, queue: rest, carry: [] }, head?.id ?? 'carry-' + now, input, now);
}

export function chatReducer(s: ChatState, a: ChatAction): ChatState {
  switch (a.type) {
    case 'send':
      if (running(s)) return { ...s, queue: [...s.queue, { id: a.id, text: a.text }] };
      return start({ ...s, carry: [] }, a.id, [...s.carry, a.text], a.now);
    case 'step':
      return updateRunning(s, t => ({ ...t, steps: [...t.steps, a.label] }));
    case 'finish':
      return startNext(updateRunning(s, t => ({ ...t, status: 'done', endedAt: a.now, expanded: false })), a.now);
    case 'fail':
      return startNext(updateRunning(s, t => ({ ...t, status: 'error', endedAt: a.now, error: a.message })), a.now);
    case 'toggle':
      return { ...s, turns: s.turns.map(t => (t.id === a.id && t.status !== 'running' ? { ...t, expanded: !t.expanded } : t)) };
    case 'applyNow': {
      const item = s.queue.find(q => q.id === a.id);
      if (!item) return s;
      return { ...s, queue: s.queue.filter(q => q.id !== a.id), carry: [...s.carry, item.text] };
    }
    case 'removeQueued':
      return { ...s, queue: s.queue.filter(q => q.id !== a.id) };
    case 'reset':
      return EMPTY_CHAT;
  }
}

/** "N seconds of work" for a finished turn. */
export const workedSeconds = (t: Turn): number => Math.round(((t.endedAt ?? t.startedAt) - t.startedAt) / 1000);

export interface QuestionDeck {
  readonly questions: readonly string[];
  readonly answers: readonly string[];
  readonly index: number;
  readonly phase: 'asking' | 'approve';
  answer(text: string): QuestionDeck;
  skip(): QuestionDeck;
}

function deck(questions: readonly string[], answers: readonly string[], index: number, phase: QuestionDeck['phase']): QuestionDeck {
  return {
    questions, answers, index, phase,
    answer: text => (index + 1 >= questions.length
      ? deck(questions, [...answers, text], index, 'approve')
      : deck(questions, [...answers, text], index + 1, 'asking')),
    skip: () => deck(questions, answers, index, 'approve'),
  };
}

/** Question cards shown one at a time; answering the last or skipping moves to the approval card. */
export const askQuestions = (questions: readonly string[]): QuestionDeck => deck(questions, [], 0, questions.length > 0 ? 'asking' : 'approve');

export interface ChangeRecord {
  readonly path: string;
  readonly before: string;
  readonly after: string;
  readonly applied: boolean;
  /** The place was changed since (by hand or another change), so undo or reapply left it alone. */
  readonly stale?: boolean;
}
/** Undo (applied false) writes before back; reapply writes after again. The caller saves the value this returns. */
export const applyChange = (change: ChangeRecord, applied: boolean): ChangeRecord => ({ ...change, applied });
export const changeValue = (change: ChangeRecord): string => (change.applied ? change.after : change.before);

/** "/cmd" at the start of the input opens the slash popover. */
export function slashQuery(text: string): string | null {
  return /^\/(\S*)$/.exec(text)?.[1] ?? null;
}

/** "@word" as the last word (after a space or at the start) opens the mention popover. */
export function mentionQuery(text: string): string | null {
  return /(?:^|\s)@(\S*)$/.exec(text)?.[1] ?? null;
}

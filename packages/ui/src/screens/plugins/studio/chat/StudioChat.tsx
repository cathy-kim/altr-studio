import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { errorCode, errorText } from '../../../../labels.ts';
import { EMPTY_CHAT, applyChange, chatReducer, type ChatState, type ChangeRecord } from '../state/chat-turns.ts';
import {
  type ApproveDecision, type ApproveRequest, type ChatQuestion, type ChatRunner, type ContextChip, type SeedTurn,
  type ChatCommand, type ChatOutbox, type ThinkDepth, type ThreadSummary, type TurnExtra, allApplied, parseCommand, slashCommands,
} from './chat-model.ts';
import { ChatCards, type Pending, type Progress } from './ChatCards.tsx';
import { ChatComposer, type ComposerModel } from './ChatComposer.tsx';
import { ChatIcon } from './ChatIcons.tsx';
import { ChatTurn } from './ChatTurn.tsx';
import { Fragment, type ReactNode } from 'react';
import { useDismiss } from './useDismiss.ts';
import './chat.css';

export interface StudioChatProps extends ComposerModel {
  readonly thread: string;
  /** Runs one turn with the selected provider; it reports steps, asks questions and asks approval through `io`. */
  readonly run: ChatRunner;
  /** Writes each change's current value (changeValue) back to the pack: undo sends applied false, reapply true. */
  readonly onApplyChanges: (changes: readonly ChangeRecord[]) => Promise<readonly ChangeRecord[] | void> | readonly ChangeRecord[] | void;
  /** Finished turns the chat opens with, such as the run that created the work. */
  readonly seed?: readonly SeedTurn[];
  /** Shown at the top of the message list, before any turn (the web phone Studio's opening line and page cards). */
  readonly lead?: ReactNode;
  /** Shown in the message list right after a turn (the web phone Studio puts its page cards under the first answer). */
  readonly afterTurn?: (turnId: string, index: number) => ReactNode;
  /** Context pinned from the other panels (picked elements); sending the turn consumes them. */
  readonly context?: readonly ContextChip[];
  readonly onDropContext?: (key: string) => void;
  /** People and episodes offered after "@". */
  readonly mentions?: readonly string[];
  /** Earlier conversations, newest first; the current thread is shown on top. */
  readonly history?: readonly ThreadSummary[];
  readonly onOpenThread?: (id: string) => void;
  readonly onOpenArchived?: () => void;
  readonly onNewChat?: () => void;
  readonly onFork?: (turnId: string) => void;
  /** Lines the other panels left in this conversation, such as "2화 상세에서 요청: …"; shown after the turns. */
  readonly notes?: readonly string[];
  /** Sends a text through the chat as if typed, with its own context labels (a canvas prompt). */
  readonly outbox?: ChatOutbox | null;
  /** "/compact", "/publish", "/later text": true when the owner handled it; otherwise the text goes out as a message. */
  readonly onCommand?: (cmd: ChatCommand, rest: string) => boolean;
  /**
   * The work is still being made: sending waits, and the composer says why. The create card in `lead` carries the run.
   */
  readonly hold?: string;
  /** The finished turns whenever they change and nothing runs, so the owner can keep the conversation. */
  readonly onSnapshot?: (turns: readonly SeedTurn[]) => void;
}

const STOPPED = 'stopped';
let nextId = 0;
const newId = () => 'turn-' + Date.now().toString(36) + '-' + (nextId++).toString(36);

function seedState(seed: readonly SeedTurn[]): ChatState {
  return {
    ...EMPTY_CHAT,
    turns: seed.map(s => ({ id: s.id, input: s.input, status: 'done' as const, startedAt: s.startedAt, endedAt: s.endedAt, steps: s.steps, expanded: false })),
  };
}
const seedExtras = (seed: readonly SeedTurn[]): Record<string, TurnExtra> =>
  Object.fromEntries(seed.map(s => [s.id, { context: s.context ?? [], answer: s.answer, changes: s.changes, images: s.images, fixed: s.fixed }]));
const NO_EXTRA: TurnExtra = { context: [] };

function placeholderFor(running: boolean, turns: number) {
  if (running) return t('plugins-studio.v5PhQueue');
  if (turns > 0) return t('plugins-studio.v5PhMore');
  return t('plugins-studio.v5PhFirst');
}

/** The OhMyGame style chat card: turns fold to one line, questions and approvals are cards over the composer, follow-ups queue while a turn runs. */
export function StudioChat(props: StudioChatProps) {
  useI18n();
  const { thread, run, seed = [], context = [], mentions = [], history = [] } = props;
  const [chat, dispatch] = useReducer(chatReducer, seed, seedState);
  const [extras, setExtras] = useState<Record<string, TurnExtra>>(() => seedExtras(seed));
  const [pending, setPending] = useState<Pending | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [text, setText] = useState('');
  const [tags, setTags] = useState<readonly string[]>([]);
  const [plan, setPlan] = useState(false);
  const [depth, setDepth] = useState<ThinkDepth>('normal');
  const [histOpen, setHistOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const resolver = useRef<((value: readonly string[] | null | ApproveDecision) => void) | null>(null);
  const controller = useRef<AbortController | null>(null);
  const started = useRef(new Set<string>());
  const allowAlways = useRef(false);
  const latest = useRef(props);
  const log = useRef<HTMLDivElement>(null);
  const histRef = useRef<HTMLDivElement>(null);
  useDismiss(histRef, histOpen, () => setHistOpen(false));
  const extrasRef = useRef(extras);
  useEffect(() => { latest.current = props; });
  useEffect(() => { extrasRef.current = extras; });
  const extrasFor = (id: string) => extrasRef.current[id] ?? NO_EXTRA;

  const live = chat.turns.find(turn => turn.status === 'running');
  const running = live !== undefined;

  const patchExtra = useCallback((id: string, patch: Partial<TurnExtra>) =>
    setExtras(all => ({ ...all, [id]: { ...(all[id] ?? NO_EXTRA), ...patch } })), []);

  // A turn the reducer starts (sent, or taken from the queue) runs once against the provider.
  useEffect(() => {
    if (!live || started.current.has(live.id)) return;
    started.current.add(live.id);
    const ctrl = new AbortController();
    controller.current = ctrl;
    const { signal } = ctrl;
    const step = (label: string) => { if (!signal.aborted) dispatch({ type: 'step', label }); };
    const io = {
      step,
      progress: (current: number, total: number, label: string, steps?: readonly string[]) => { if (!signal.aborted) setProgress({ current, total, label, ...(steps ? { steps } : {}) }); },
      ask: (questions: readonly ChatQuestion[]) => new Promise<readonly string[] | null>(resolve => {
        if (signal.aborted || questions.length === 0) return resolve(questions.length === 0 ? [] : null);
        resolver.current = value => resolve(Array.isArray(value) ? value : null);
        setPending({ kind: 'ask', questions, index: 0, answers: [] });
      }),
      approve: (request: ApproveRequest) => new Promise<ApproveDecision>(resolve => {
        if (signal.aborted) return resolve('deny');
        if (allowAlways.current) return resolve('always');
        resolver.current = value => resolve(typeof value === 'string' ? value : 'deny');
        setPending({ kind: 'approve', request });
      }),
    };
    const p = latest.current;
    run({ input: live.input, context: extrasFor(live.id).context, plan, provider: p.provider, depth, signal }, io).then(
      result => {
        if (signal.aborted) return;
        patchExtra(live.id, { answer: result.answer, changes: result.changes, images: result.images });
        setProgress(null);
        dispatch({ type: 'finish', now: Date.now() });
      },
      (error: unknown) => {
        if (signal.aborted) return;
        setProgress(null);
        if (errorCode(error) === 'auth') patchExtra(live.id, { authError: true });
        dispatch({ type: 'fail', message: errorText(error), now: Date.now() });
      },
    );
    // The turn's input, context, plan and depth are read once, when the turn starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live?.id]);

  // Tick the "N seconds of work" line while a turn runs.
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, [running]);
  useEffect(() => () => controller.current?.abort(), []);

  // Keep the conversation: finished turns go to the owner whenever nothing runs.
  useEffect(() => {
    if (running || !latest.current.onSnapshot) return;
    latest.current.onSnapshot(chat.turns.filter(turn => turn.status === 'done').map(turn => {
      const extra = extras[turn.id] ?? NO_EXTRA;
      return { id: turn.id, input: turn.input, steps: turn.steps, startedAt: turn.startedAt, endedAt: turn.endedAt ?? turn.startedAt,
        context: extra.context, answer: extra.answer ?? '', ...(extra.changes ? { changes: extra.changes } : {}),
        ...(extra.images ? { images: extra.images } : {}), ...(extra.fixed ? { fixed: true } : {}) };
    }));
  }, [chat.turns, extras, running]);

  // A text another panel sends goes out like a typed one, once per outbox id.
  const sentOutbox = useRef<string | null>(null);
  const outbox = props.outbox;
  useEffect(() => {
    if (!outbox || sentOutbox.current === outbox.id) return;
    sentOutbox.current = outbox.id;
    if (outbox.plan) setPlan(true);
    submit(outbox.text, outbox.context ?? []);
    // submit reads the latest props itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outbox?.id]);

  const turnCount = chat.turns.length;
  const stepCount = live?.steps.length ?? 0;
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turnCount, stepCount, chat.queue.length, pending]);

  const settle = (value: readonly string[] | null | ApproveDecision) => {
    const resolve = resolver.current;
    resolver.current = null;
    setPending(null);
    resolve?.(value);
  };

  const submit = (q: string, extra: readonly string[]) => {
    const id = newId();
    const labels = [...extra, ...context.map(c => c.label), ...tags];
    extrasRef.current = { ...extrasRef.current, [id]: { context: labels } };
    setExtras(extrasRef.current);
    setTags([]);
    context.forEach(c => props.onDropContext?.(c.key));
    dispatch({ type: 'send', id, text: q, now: Date.now() });
  };
  const send = () => {
    const q = text.trim();
    if (!q || props.hold) return;
    setText('');
    if (q === '/plan') { setPlan(p => !p); return; }
    const command = parseCommand(q);
    if (command && latest.current.onCommand?.(command.cmd, command.rest)) return;
    submit(q, []);
  };
  const stop = () => {
    if (!live) return;
    controller.current?.abort();
    settle(null);
    setProgress(null);
    patchExtra(live.id, { stopped: true });
    dispatch({ type: 'fail', message: STOPPED, now: Date.now() });
  };
  const newChat = () => {
    controller.current?.abort();
    settle(null);
    setProgress(null);
    allowAlways.current = false;
    setExtras({});
    setHistOpen(false);
    dispatch({ type: 'reset' });
    props.onNewChat?.();
  };
  const answer = (label: string) => {
    if (pending?.kind !== 'ask') return;
    const answers = [...pending.answers, label];
    if (pending.index + 1 < pending.questions.length) { setPending({ ...pending, index: pending.index + 1, answers }); return; }
    dispatch({ type: 'step', label: t('plugins-studio.v5AnsweredQuestions', { count: pending.questions.length }) });
    settle(answers);
  };
  const skip = () => {
    dispatch({ type: 'step', label: t('plugins-studio.v5SkippedQuestions') });
    settle(null);
  };
  const decide = (decision: ApproveDecision) => {
    if (pending?.kind !== 'approve') return;
    if (decision === 'always') allowAlways.current = true;
    const label = {
      once: t('plugins-studio.v5AllowedOne', { count: pending.request.count }),
      always: t('plugins-studio.v5AllowedAlways'),
      deny: t('plugins-studio.v5DeniedLog'),
    }[decision];
    dispatch({ type: 'step', label });
    settle(decision);
  };
  const applyNow = (id: string) => {
    const item = chat.queue.find(q => q.id === id);
    if (!item) return;
    dispatch({ type: 'applyNow', id });
    if (running) dispatch({ type: 'step', label: t('plugins-studio.v5DirectionApplied', { text: item.text }) });
  };
  const flip = async (id: string) => {
    const changes = extrasFor(id).changes;
    if (!changes || changes.length === 0) return;
    const next = changes.map(c => applyChange(c, !allApplied(changes)));
    // The owner answers with the records as they stand: one edited by hand since keeps its state and comes back stale.
    const result = await props.onApplyChanges(next);
    patchExtra(id, { changes: result ?? next });
  };

  const lastId = chat.turns.at(-1)?.id;
  const placeholder = props.hold ?? placeholderFor(running, turnCount);

  return <div className="oc-sv5c" data-studio="chat-card">
    <div className="oc-sv5-strip oc-sv5c-strip" ref={histRef}>
      <span className="oc-sv5c-thread"><ChatIcon name="message" size={15} /><span>{thread}</span></span>
      <span className="oc-sv5-strip__end">
        <button type="button" className="oc-sv5-iconbtn" data-studio="history" aria-label={t('plugins-studio.v5History')} title={t('plugins-studio.v5History')}
          aria-expanded={histOpen} onClick={() => setHistOpen(o => !o)}><ChatIcon name="history" size={16} /></button>
        <button type="button" className="oc-sv5-iconbtn" data-studio="new-chat" aria-label={t('plugins-studio.v5NewChat')} title={t('plugins-studio.v5NewChat')}
          onClick={newChat}><ChatIcon name="square-pen" size={16} /></button>
      </span>
      {histOpen ? <div className="oc-sv5-pop oc-sv5c-pop--hist" data-studio="history-pop" role="menu" aria-label={t('plugins-studio.v5History')}>
        <button type="button" role="menuitem" className="oc-sv5-pop__row" data-on aria-current="true" onClick={() => setHistOpen(false)}>
          <span>{thread}</span><small>{t('plugins-studio.v5Now')}</small></button>
        {history.map(h => <button key={h.id} type="button" role="menuitem" className="oc-sv5-pop__row" data-studio="history-row"
          onClick={() => { setHistOpen(false); props.onOpenThread?.(h.id); }}><span>{h.title}</span><small>{h.when}</small></button>)}
        {props.onOpenArchived ? <>
          <span className="oc-sv5c-rule" aria-hidden="true" />
          <button type="button" role="menuitem" className="oc-sv5-pop__row" onClick={() => { setHistOpen(false); props.onOpenArchived?.(); }}>
            <span>{t('plugins-studio.v5Archived')}</span></button>
        </> : null}
      </div> : null}
    </div>
    <div className="oc-sv5c-log" data-studio="chat-log" ref={log} aria-live="polite">
      {props.lead}
      {chat.turns.map((turn, index) => <Fragment key={turn.id}><ChatTurn turn={turn} extra={extras[turn.id] ?? NO_EXTRA} last={turn.id === lastId} now={now}
        waiting={turn.status === 'running' && pending !== null} onToggle={id => dispatch({ type: 'toggle', id })} onFlip={id => { void flip(id); }}
        onEdit={setText} onFork={props.onFork} />{props.afterTurn?.(turn.id, index)}</Fragment>)}
      {props.notes?.map((note, i) => <div key={i + note} className="oc-sv5c-step oc-sv5c-note" data-studio="chat-note"><ChatIcon name="check" strokeWidth={2} /><span><b>{note}</b></span></div>)}
    </div>
    <div className="oc-sv5c-dock">
      <ChatCards progress={running ? progress : null} queue={chat.queue} pending={pending} onApplyNow={applyNow}
        onRemoveQueued={id => dispatch({ type: 'removeQueued', id })} onAnswer={answer} onSkip={skip} onDecide={decide} />
      <ChatComposer text={text} onText={setText} onSend={send} onStop={stop} running={running} placeholder={placeholder}
        chips={context} onDropChip={key => props.onDropContext?.(key)} tags={tags}
        onAddTag={tag => setTags(ts => (ts.includes(tag) ? ts : [...ts, tag]))} onDropTag={tag => setTags(ts => ts.filter(x => x !== tag))}
        mentions={mentions} commands={slashCommands(props.usage)} plan={plan} onPlan={setPlan} depth={depth} onDepth={setDepth}
        providers={props.providers} provider={props.provider} onProvider={props.onProvider} usage={props.usage} onAttach={props.onAttach} />
    </div>
  </div>;
}
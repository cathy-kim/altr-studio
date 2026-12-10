import type { ProductionSpec, StudioEditor } from '@opencharacter/core/studio';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '../../../../i18n/index.ts';
import { errorCode, errorText } from '../../../../labels.ts';
import { CreationCard, type CreationView } from '../chat/CreationCard.tsx';
import type { ProviderOption } from '../chat/chat-model.ts';
import { askQuestions, productionFor, withAnswers, withProduction } from '../home/home-model.ts';
import { creationOf, rememberCreation, type CreationRecord } from '../state/chat-threads.ts';
import { creationStage, creationSteps, fillInput, isMaking, requestOf, type PendingCreation } from '../state/creation.ts';

type Making = CreationRecord & { readonly making: PendingCreation };
type RunResult = { readonly kind: 'done' } | { readonly kind: 'auth' } | { readonly kind: 'failed'; readonly reason: string };
type Fill = NonNullable<StudioEditor['fill']>;

/**
 * Draft runs in flight, by work. A run outlives the work screen that started it: leaving the screen (the rail, an app
 * switch and back, React's StrictMode double effects) must not start the same request again. A screen that mounts while
 * its work has a run here follows that run instead. A failed or unauthorised run stays here so the screen that comes
 * back shows that step's failure; a finished one leaves.
 */
const RUNS = new Map<string, Promise<RunResult>>();

/** Starts the draft run for a work and keeps it in RUNS. The run itself writes the finished record (no pending part). */
function launch(packId: string, fill: Fill, begun: Making, provider: string): Promise<RunResult> {
  rememberCreation(packId, begun);
  const run = fill(packId, fillInput(begun, provider)).then((): RunResult => {
    const { making: _done, ...rest } = begun;
    rememberCreation(packId, { ...rest, endedAt: Date.now() });
    return { kind: 'done' };
  }, (cause: unknown): RunResult => errorCode(cause) === 'auth'
    ? { kind: 'auth' }
    : { kind: 'failed', reason: t('plugins-studio.v5MakeFailed', { reason: errorText(cause) }) });
  RUNS.set(packId, run);
  void run.then(result => { if (result.kind === 'done' && RUNS.get(packId) === run) RUNS.delete(packId); });
  return run;
}

/** For tests: forget every run in flight. */
export function resetCreationRuns(): void { RUNS.clear(); }

interface CreationOptions {
  readonly packId: string;
  readonly editor: Pick<StudioEditor, 'fill'> | undefined;
  /** Connected subscriptions; with none, a connect card stands where the plan card goes. */
  readonly providers: readonly ProviderOption[];
  /** The subscriptions were read: before that the plan card waits instead of a connect card flashing. */
  readonly providersKnown: boolean;
  readonly provider: string;
  /** Reads the filled work again so the flow, canvas and preview show it. */
  readonly reload: () => Promise<void>;
  /** The run finished: the conversation opens again with the create run as its first turn. */
  readonly onDone: () => void;
  /** Opens AI connections over this work and comes back to it. */
  readonly onConnect: () => void;
}

/** Plan card steps, counted from 1: the empty work (done on the home), the draft, matching the production card, the preview. */
const DRAFT_STEP = 2;
const CHECK_STEP = 3;
const PREVIEW_STEP = 4;

/**
 * The create run of a work made empty from the home. The chat panel shows the request, then the questions when
 * asked for, the production card, and the plan card whose steps go on. The confirmed answers and settings are kept in
 * the creation record at once, so a work whose app closed reopens where it stopped ("만드는 중").
 */
export function useCreation({ packId, editor, providers, providersKnown, provider, reload, onDone, onConnect }: CreationOptions): { readonly making: boolean; readonly card: ReactNode } {
  const [record, setRecord] = useState<Making | null>(() => {
    const stored = creationOf(packId);
    return isMaking(stored) ? stored : null;
  });
  const [picked, setPicked] = useState<readonly number[]>([]);
  const [spec, setSpec] = useState<ProductionSpec | null>(null);
  const [run, setRun] = useState<{ readonly current: number; readonly failed?: string } | null>(() => (RUNS.has(packId) ? { current: DRAFT_STEP } : null));
  const [authFailed, setAuthFailed] = useState(false);
  const planShown = useRef<number | undefined>(undefined);
  const latest = useRef({ reload, onDone });
  latest.current = { reload, onDone };
  const alive = useRef(true);
  // The run this screen follows (kept after it ends, so a settled failure is not followed again) and this follow's token.
  const following = useRef<{ readonly going: Promise<RunResult>; readonly token: object } | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; following.current = null; }; }, []);

  const save = useCallback((next: Making) => { rememberCreation(packId, next); setRecord(next); }, [packId]);
  const stage = record ? creationStage(record) : null;
  const questions = useMemo(() => (record ? askQuestions(requestOf(record)) : []), [record]);
  const connected = providers.length > 0 && !authFailed;
  // The model picked on the home while it is still connected, else the one picked now.
  const chosen = record?.making.provider;
  const model = chosen && providers.some(p => p.id === chosen) ? chosen
    : providers.some(p => p.id === provider) ? provider : providers[0]?.id ?? '';

  /** Follows a run (just started here, or still going from an earlier screen) to its end, once per screen. */
  const follow = useCallback(async (going: Promise<RunResult>) => {
    if (following.current?.going === going) return;
    const token = {};
    following.current = { going, token };
    const mine = () => alive.current && following.current?.token === token;
    setRun({ current: DRAFT_STEP });
    const result = await going;
    if (!mine()) return;
    if (result.kind === 'auth') { setAuthFailed(true); setRun(null); return; }
    if (result.kind === 'failed') { setRun({ current: DRAFT_STEP, failed: result.reason }); return; }
    setRun({ current: CHECK_STEP });
    await latest.current.reload().catch(() => undefined);
    if (!mine()) return;
    setRun({ current: PREVIEW_STEP });
    setRecord(null);
    setRun(null);
    latest.current.onDone();
  }, []);

  const start = useCallback((current: Making) => {
    if (!editor?.fill) return;
    const begun: Making = { ...current, making: { ...current.making, started: true } };
    setRecord(begun);
    void follow(launch(packId, editor.fill.bind(editor), begun, model));
  }, [editor, packId, model, follow]);

  // A run still going (or stopped with a failure) for this work is followed, never started again. A confirmed run starts
  // by itself once an AI is connected; a run the app closed on (started, nothing in flight) waits for "이어서 만들기".
  useEffect(() => {
    if (!record || stage !== 'run') return;
    const going = RUNS.get(packId);
    if (going) { void follow(going); return; }
    if (run || !connected || record.making.started) return;
    start(record);
  }, [record, stage, run, connected, packId, follow, start]);

  if (!record || !stage) return { making: false, card: null };
  let view: CreationView;
  if (stage === 'ask') view = { kind: 'ask', questions, index: picked.length };
  else if (stage === 'production') view = { kind: 'production', spec: spec ?? productionFor(requestOf(record)) };
  else if (!connected && providersKnown && !run) view = { kind: 'connect' };
  else view = { kind: 'plan', steps: creationSteps(record.making.kind), current: run?.current ?? DRAFT_STEP,
    ...(run?.failed !== undefined ? { failed: run.failed } : {}), ...(!run && record.making.started ? { paused: true } : {}) };
  if (view.kind === 'plan' && planShown.current === undefined) planShown.current = Math.max(0, Date.now() - record.startedAt);

  const answer = (option: number) => {
    const next = [...picked, option];
    if (next.length < questions.length) { setPicked(next); return; }
    const answered = withAnswers(requestOf(record), questions, next);
    setPicked([]);
    save({ ...record, making: { ...record.making, kind: answered.kind, answers: answered.answers ?? [] } });
  };
  const confirm = () => {
    const confirmedSpec = spec ?? productionFor(requestOf(record));
    const confirmed = withProduction(requestOf(record), confirmedSpec);
    setSpec(null);
    save({ ...record, production: confirmedSpec, making: { ...record.making, kind: confirmed.kind } });
  };
  const connect = () => { setAuthFailed(false); RUNS.delete(packId); onConnect(); };
  return {
    making: true,
    card: <CreationCard text={record.text} view={view} onAnswer={answer} onSpec={setSpec} onConfirm={confirm} onConnect={connect}
      onRetry={() => { RUNS.delete(packId); start(record); }} {...(planShown.current !== undefined ? { planShownMs: planShown.current } : {})} />,
  };
}

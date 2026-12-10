import { t } from '../../../../i18n/index.ts';
import type { Queued } from '../state/chat-turns.ts';
import type { ApproveDecision, ApproveRequest, ChatQuestion } from './chat-model.ts';
import { ChatIcon } from './ChatIcons.tsx';
import { PlanCard } from './PlanCard.tsx';

export type Pending =
  | { readonly kind: 'ask'; readonly questions: readonly ChatQuestion[]; readonly index: number; readonly answers: readonly string[] }
  | { readonly kind: 'approve'; readonly request: ApproveRequest };

export interface Progress { readonly current: number; readonly total: number; readonly label: string; readonly steps?: readonly string[] }

interface ChatCardsProps {
  readonly progress: Progress | null;
  readonly queue: readonly Queued[];
  readonly pending: Pending | null;
  readonly onApplyNow: (id: string) => void;
  readonly onRemoveQueued: (id: string) => void;
  readonly onAnswer: (label: string) => void;
  readonly onSkip: () => void;
  readonly onDecide: (decision: ApproveDecision) => void;
}

function AskCard({ pending, onAnswer, onSkip }: { pending: Extract<Pending, { kind: 'ask' }>; onAnswer: (label: string) => void; onSkip: () => void }) {
  const q = pending.questions[pending.index];
  if (!q) return null;
  return <div className="oc-sv5c-qcard" data-studio="qcard" data-index={pending.index} role="group" aria-label={q.title}>
    <div className="oc-sv5c-qcard__head"><b>{q.title}</b><span>{pending.index + 1} / {pending.questions.length}</span></div>
    {q.options.map((o, i) => <button key={o.label} type="button" className="oc-sv5c-qcard__opt" data-studio="qcard-opt" onClick={() => onAnswer(o.label)}>
      <span><b>{o.label}</b>{i === 0 ? <em>{t('plugins-studio.v5Recommended')}</em> : null}</span>
      {o.desc ? <small>{o.desc}</small> : null}
    </button>)}
    <div className="oc-sv5c-qcard__foot">
      <button type="button" data-studio="qcard-skip" onClick={onSkip}>{t('plugins-studio.v5Skip')}</button>
      <span>{t('plugins-studio.v5SkipHint')}</span>
    </div>
  </div>;
}

function ApproveCard({ request, onDecide }: { request: ApproveRequest; onDecide: (decision: ApproveDecision) => void }) {
  const title = t('plugins-studio.v5ApproveTitle', { count: request.count });
  return <div className="oc-sv5c-qcard" data-studio="approve" role="group" aria-label={title}>
    <div className="oc-sv5c-qcard__head"><b>{title}</b></div>
    <div className="oc-sv5c-qcard__code">{t('plugins-studio.v5ApproveCost', { count: request.count, credits: request.credits })}</div>
    <div className="oc-sv5c-qcard__btns">
      <button type="button" className="oc-sv5c-go" data-studio="approve-once" onClick={() => onDecide('once')}>{t('plugins-studio.v5Allow')}</button>
      <button type="button" className="oc-sv5c-btn" data-studio="approve-always" onClick={() => onDecide('always')}>{t('plugins-studio.v5AllowAlways')}</button>
      <button type="button" className="oc-sv5c-btn" data-studio="approve-deny" onClick={() => onDecide('deny')}>{t('plugins-studio.v5Deny')}</button>
    </div>
  </div>;
}

/** What sits over the composer while a turn runs: the plan line, queued messages, and the question or approval card. */
export function ChatCards({ progress, queue, pending, onApplyNow, onRemoveQueued, onAnswer, onSkip, onDecide }: ChatCardsProps) {
  return <>
    {progress ? <PlanCard current={progress.current} total={progress.total} label={progress.label} {...(progress.steps ? { steps: progress.steps } : {})} /> : null}
    {queue.map(q => <div key={q.id} className="oc-sv5c-queued" data-studio="queued">
      <ChatIcon name="clock" /><span>{q.text}</span>
      <button type="button" className="oc-sv5c-queued__now" data-studio="queued-apply" onClick={() => onApplyNow(q.id)}>{t('plugins-studio.v5ApplyNow')}</button>
      <button type="button" className="oc-sv5c-mini" data-studio="queued-remove" aria-label={t('plugins-studio.v5RemoveQueued')} title={t('plugins-studio.v5RemoveQueued')}
        onClick={() => onRemoveQueued(q.id)}><ChatIcon name="x" /></button>
    </div>)}
    {pending?.kind === 'ask' ? <AskCard pending={pending} onAnswer={onAnswer} onSkip={onSkip} /> : null}
    {pending?.kind === 'approve' ? <ApproveCard request={pending.request} onDecide={onDecide} /> : null}
  </>;
}

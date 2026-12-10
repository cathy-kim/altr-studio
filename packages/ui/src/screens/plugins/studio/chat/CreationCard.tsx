import type { ProductionSpec } from '@opencharacter/core/studio';
import { useEffect, useRef } from 'react';
import { t } from '../../../../i18n/index.ts';
import { HomeAsk } from '../home/HomeAsk.tsx';
import type { HomeQuestion } from '../home/home-model.ts';
import { HomeProduction } from '../home/HomeProduction.tsx';
import { PlanCard } from './PlanCard.tsx';
import '../home/home.css';
import './chat.css';

/** What the create card shows under the request, in order: the questions, the production card, the connect card, the plan. */
export type CreationView =
  | { readonly kind: 'ask'; readonly questions: readonly HomeQuestion[]; readonly index: number }
  | { readonly kind: 'production'; readonly spec: ProductionSpec }
  | { readonly kind: 'connect' }
  | { readonly kind: 'plan'; readonly steps: readonly string[]; readonly current: number; readonly failed?: string; readonly paused?: boolean };

interface CreationCardProps {
  /** The sentence the writer sent from the home. */
  readonly text: string;
  readonly view: CreationView;
  readonly onAnswer: (option: number) => void;
  readonly onSpec: (spec: ProductionSpec) => void;
  readonly onConfirm: () => void;
  readonly onConnect: () => void;
  /** Runs the stopped step again (a failed step, or the step the app closed on). */
  readonly onRetry: () => void;
  /** Milliseconds from pressing make on the home to the plan card showing (measured as plan_shown_ms). */
  readonly planShownMs?: number;
}

/**
 * The first turn of a work made from the home, in the chat panel: the request bubble, then "ask before making"
 * questions when asked for, then the production card (format defaults and genre suggestions), then the plan card whose
 * steps go on one by one. With no AI connected, a connect card stands where the plan card goes.
 */
export function CreationCard({ text, view, onAnswer, onSpec, onConfirm, onConnect, onRetry, planShownMs }: CreationCardProps) {
  const root = useRef<HTMLDivElement>(null);
  // A long card (the production card in the ~360px panel) would push the request out of sight: show the card from its top,
  // after the log's own scroll to the end.
  useEffect(() => {
    if (view.kind !== 'production' && view.kind !== 'ask') return;
    const frame = requestAnimationFrame(() => root.current?.scrollIntoView?.({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [view.kind]);
  return <div ref={root} className="oc-sv5c-turn oc-sv5c-make" data-studio="make" data-stage={view.kind}
    data-plan-shown-ms={view.kind === 'plan' && planShownMs !== undefined ? planShownMs : undefined}>
    <div className="oc-sv5c-me" data-studio="make-said">{text}</div>
    {view.kind === 'ask' ? <HomeAsk questions={view.questions} index={view.index} onAnswer={onAnswer} /> : null}
    {view.kind === 'production' ? <HomeProduction text={text} said={false} spec={view.spec} onChange={onSpec} onConfirm={onConfirm} /> : null}
    {view.kind === 'connect' ? <div className="oc-sv5c-qcard" data-studio="make-connect" role="group" aria-label={t('plugins-studio.v5MakeConnectTitle')}>
      <div className="oc-sv5c-qcard__head"><b>{t('plugins-studio.v5MakeConnectTitle')}</b></div>
      <p className="oc-sv5c-make__sub">{t('plugins-studio.v5MakeConnectSub')}</p>
      <div className="oc-sv5c-qcard__btns">
        <button type="button" className="oc-sv5c-go" data-studio="make-connect-go" onClick={onConnect}>{t('plugins-studio.v5MakeConnect')}</button>
      </div>
    </div> : null}
    {view.kind === 'plan' ? <PlanCard current={view.current} total={view.steps.length} label={view.steps[view.current - 1] ?? ''} steps={view.steps}
      {...(view.failed !== undefined ? { failed: view.failed, onRetry } : view.paused ? { failed: t('plugins-studio.v5MakePaused'), retryLabel: t('plugins-studio.v5MakeResume'), onRetry } : {})} /> : null}
  </div>;
}

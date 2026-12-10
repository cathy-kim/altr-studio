import { t } from '../../../../i18n/index.ts';
import { ChatIcon } from './ChatIcons.tsx';

export interface PlanCardProps {
  /** The step on now, counted from 1. */
  readonly current: number;
  readonly total: number;
  readonly label: string;
  /** Every step's label, when the runner knows them. */
  readonly steps?: readonly string[];
  /** The current step stopped: its row says why, and the card offers to run that step again. */
  readonly failed?: string;
  readonly retryLabel?: string;
  readonly onRetry?: () => void;
}

/** The plan card: which step of how many, the step's label and the list of steps (done ones struck through). */
export function PlanCard({ current, total, label, steps, failed, retryLabel, onRetry }: PlanCardProps) {
  return <div className="oc-sv5c-plan" data-studio="plan-progress" data-failed={failed !== undefined || undefined}>
    <ChatIcon name="list-checks" /><b>{t('plugins-studio.v5PlanProgress', { current, total })}</b><span>{label}</span>
    {steps?.length ? <ol className="oc-sv5c-plan__steps">{steps.map((step, i) =>
      <li key={i} data-studio="plan-step" data-done={i < current - 1 || undefined} aria-current={i === current - 1 ? 'step' : undefined}
        data-failed={(failed !== undefined && i === current - 1) || undefined}>{step}</li>)}</ol> : null}
    {failed !== undefined ? <div className="oc-sv5c-plan__fail" data-studio="plan-failed" role="alert">
      <span>{failed}</span>
      {onRetry ? <button type="button" className="oc-sv5c-go" data-studio="plan-retry" onClick={onRetry}>{retryLabel ?? t('plugins-studio.v5MakeRetry')}</button> : null}
    </div> : null}
  </div>;
}

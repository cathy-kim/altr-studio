import { t, useI18n } from '../../../../i18n/index.ts';
import { WorkIcon } from './WorkIcons.tsx';
import './work-extras.css';

export interface SaveAlertProps {
  /** Why the save failed, as the editor said it. */
  readonly message: string;
  /** Another edit (another window or device) was saved first. */
  readonly conflict: boolean;
  readonly busy?: boolean;
  /** Saves the writer's input again (not a conflict). */
  readonly onRetry: () => void;
  /** Reads the saved work again and puts the writer's input back on top of it. */
  readonly onReloadKeep: () => void;
  /** Reads the saved work again and drops the writer's input. */
  readonly onReload: () => void;
}

/** A failed save on the work screen: the reason, and a way forward that never throws the writer's input away silently. */
export function SaveAlert({ message, conflict, busy = false, onRetry, onReloadKeep, onReload }: SaveAlertProps) {
  useI18n();
  return <div className="oc-sv5-savealert" role="alert" data-studio="save-alert" data-conflict={conflict || undefined}>
    <WorkIcon name="alert" size={15} />
    <span className="oc-sv5-savealert__text">
      <b>{conflict ? t('plugins-studio.v5SaveConflict') : t('plugins-studio.v5SaveFailed')}</b>
      <small>{message}</small>
    </span>
    <span className="oc-sv5-savealert__acts">
      {conflict
        ? <button type="button" data-studio="save-reload-keep" disabled={busy} onClick={onReloadKeep}>{t('plugins-studio.v5SaveReloadKeep')}</button>
        : <button type="button" data-studio="save-retry" disabled={busy} onClick={onRetry}>{t('plugins-studio.v5SaveRetry')}</button>}
      <button type="button" data-studio="save-reload" disabled={busy} onClick={onReload}>{t('plugins-studio.v5SaveReload')}</button>
    </span>
  </div>;
}

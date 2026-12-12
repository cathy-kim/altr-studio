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

/**
 * 다른 사람이 저장했다는 알림(같은 알림 틀). 바뀐 곳 보기는 그 사람이 잡고 있던 노드를 고르고, 열기는 최신 내용을 받는다.
 */
export function SavedNotice({ name, onShow, onOpen, onClose, busy = false }: {
  readonly name: string; readonly onShow?: (() => void) | undefined; readonly onOpen: () => void; readonly onClose: () => void; readonly busy?: boolean;
}) {
  useI18n();
  return <div className="oc-sv5-savealert" role="status" data-tone="info" data-studio="saved-by-other">
    <WorkIcon name="refresh" size={15} />
    <span className="oc-sv5-savealert__text"><b>{t('studio-team.savedBy', { name })}</b><small>{t('studio-team.savedByHint')}</small></span>
    <span className="oc-sv5-savealert__acts">
      {onShow ? <button type="button" data-studio="saved-show" onClick={onShow}>{t('studio-team.savedShow')}</button> : null}
      <button type="button" data-studio="saved-open" disabled={busy} onClick={onOpen}>{t('studio-team.open')}</button>
      <button type="button" data-studio="saved-close" aria-label={t('studio-team.close')} onClick={onClose}><WorkIcon name="x" size={13} /></button>
    </span>
  </div>;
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

import { useState } from 'react';
import type { StudioLinkState } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { TopIcon } from '../top/TopIcons.tsx';

/** The view-only link calls the owner needs (core StudioLinkApi). Each returns the new link state of the work. */
export interface LinkShare {
  readonly state: StudioLinkState;
  publish(): Promise<StudioLinkState>;
  rotate(): Promise<StudioLinkState>;
  revoke(): Promise<StudioLinkState>;
  /** Called with the new state after every change. */
  onState(state: StudioLinkState): void;
}

interface ShareLinkSectionProps {
  readonly link: LinkShare;
  readonly onCopyLink: (link: string) => void | Promise<void>;
}

/**
 * Owner's view-only link: create, copy, upload the latest again, switch to a new address, revoke.
 * People who open it must be signed in and can only read the characters, relationships and world summary.
 */
export function ShareLinkSection({ link, onCopyLink }: ShareLinkSectionProps) {
  useI18n();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const current = link.state.link;
  const act = async (work: () => Promise<StudioLinkState>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      link.onState(await work());
      setNote(done);
    } catch (error) {
      setNote(errorText(error));
    } finally { setBusy(false); }
  };
  const copy = async () => {
    if (!current?.url) return;
    try {
      await onCopyLink(current.url);
      setNote(t('plugins-studio.v5LinkCopied'));
    } catch (error) {
      setNote(errorText(error));
    }
  };
  return <div className="oc-sv5m__link" data-studio="share-link" data-on={current ? '' : undefined}>
    <div className="oc-sv5h-sec">{t('plugins-studio.v5LinkShareTitle')}</div>
    <p className="oc-sv5m__soon" data-studio="share-link-hint">{t('plugins-studio.v5LinkShareHint')}</p>
    {current ? <>
      <div className="oc-sv5m__conn">
        <TopIcon name="link" />
        <span data-studio="share-link-url" title={current.url}>{current.url ?? t('plugins-studio.v5LinkOtherDevice')}</span>
        <button type="button" className="oc-sv5m__act" data-studio="share-link-copy" disabled={busy || !current.url} onClick={() => { void copy(); }}>{t('plugins-studio.v5LinkCopy')}</button>
      </div>
      <div className="oc-sv5m__row" data-studio="share-link-actions">
        <button type="button" className="oc-sv5m__act" data-studio="share-link-refresh" disabled={busy}
          onClick={() => { void act(() => link.publish(), t('plugins-studio.v5LinkRefreshed')); }}>{t('plugins-studio.v5LinkRefresh')}</button>
        <button type="button" className="oc-sv5m__act" data-studio="share-link-rotate" disabled={busy}
          onClick={() => { void act(() => link.rotate(), t('plugins-studio.v5LinkRotated')); }}>{t('plugins-studio.v5LinkRotate')}</button>
        <button type="button" className="oc-sv5m__act" data-studio="share-link-revoke" disabled={busy}
          onClick={() => { void act(() => link.revoke(), t('plugins-studio.v5LinkRevoked')); }}>{t('plugins-studio.v5LinkRevoke')}</button>
        <small data-studio="share-link-revision">{t('plugins-studio.v5LinkRevision', { revision: current.revision })}</small>
      </div>
    </> : <div className="oc-sv5m__row">
      <button type="button" className="oc-sv5m__go" data-studio="share-link-create" disabled={busy}
        onClick={() => { void act(() => link.publish(), t('plugins-studio.v5LinkCreated')); }}>{t('plugins-studio.v5LinkCreate')}</button>
    </div>}
    {note ? <p className="oc-sv5m__note" role="status" data-studio="share-link-note">{note}</p> : null}
  </div>;
}

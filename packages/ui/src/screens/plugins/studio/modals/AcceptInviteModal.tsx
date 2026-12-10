import { useEffect, useState, type FormEvent } from 'react';
import type { StudioLinkApi, StudioLinkOpenResponse, StudioShareApi, WorkShareSummary } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { SharedWorldView } from '../shared/SharedWorldView.tsx';
import { StudioModal } from './StudioModal.tsx';

interface AcceptInviteModalProps {
  /** Present when the server announces work sharing (email invites). */
  readonly share?: Pick<StudioShareApi, 'incoming' | 'accept' | 'open'>;
  /** Present when the server announces view-only links: paste a link to read the shared summary. */
  readonly link?: Pick<StudioLinkApi, 'open'>;
  /** Opens the work once it is on this device. */
  readonly onOpenWork: (packId: string) => void;
  readonly onClose: () => void;
}

const roleKey = (access: WorkShareSummary['access']) => access === 'view' ? 'plugins-studio.v5RoleView' : 'plugins-studio.v5RoleEdit';

/** Accept an invite by the code in the email and open works shared with this account. */
export function AcceptInviteModal({ share, link, onOpenWork, onClose }: AcceptInviteModalProps) {
  useI18n();
  const [code, setCode] = useState('');
  const [works, setWorks] = useState<readonly WorkShareSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const [address, setAddress] = useState('');
  const [shown, setShown] = useState<StudioLinkOpenResponse>();
  useEffect(() => {
    let live = true;
    void share?.incoming().then(list => { if (live) setWorks(list); }).catch(error => { if (live) setNote(errorText(error)); });
    return () => { live = false; };
  }, [share]);
  const run = async (work: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    try {
      onOpenWork(await work());
    } catch (error) {
      setNote(errorText(error));
    } finally { setBusy(false); }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (share && code.trim()) void run(() => share.accept(code.trim()));
  };
  const submitLink = (event: FormEvent) => {
    event.preventDefault();
    if (!link || busy || !address.trim()) return;
    setBusy(true);
    setNote(undefined);
    link.open(address.trim()).then(setShown).catch(error => setNote(errorText(error))).finally(() => setBusy(false));
  };
  if (shown) return <StudioModal title={t('plugins-studio.v5OpenLinkTitle')} name="shared-link-view" wide onClose={onClose}>
    <SharedWorldView data={shown} />
  </StudioModal>;
  return <StudioModal title={t('plugins-studio.v5AcceptInvite')} name="accept-invite" onClose={onClose}>
    {share ? <>
    <p className="oc-sv5m__soon">{t('plugins-studio.v5AcceptInviteHint')}</p>
    <form className="oc-sv5m__row" onSubmit={submit}>
      <input className="oc-sv5m__field" data-studio="share-code" value={code} onChange={e => setCode(e.target.value)} disabled={busy}
        autoComplete="off" spellCheck={false} placeholder={t('plugins-studio.v5InviteCode')} aria-label={t('plugins-studio.v5InviteCode')} />
      <button type="submit" className="oc-sv5m__go" data-studio="share-accept" disabled={busy || !code.trim()}>{t('plugins-studio.v5Accept')}</button>
    </form>
    <div className="oc-sv5h-sec">{t('plugins-studio.v5SharedWithMe')}</div>
    <ul className="oc-sv5m__people" data-studio="share-incoming">
      {works.length ? works.map(work => <li key={work.workId} data-studio="share-work" data-work={work.workId} data-access={work.access}>
        <i aria-hidden="true">{work.title.slice(0, 1)}</i>
        <span>{work.title}</span><small>{work.owner} · {t(roleKey(work.access))}</small>
        <button type="button" className="oc-sv5m__act" data-studio="share-open" disabled={busy} onClick={() => { void run(() => share.open(work.workId)); }}>
          {t('plugins-studio.v5OpenShared')}
        </button>
      </li>) : <li data-studio="share-none"><span>{t('plugins-studio.v5NoSharedWorks')}</span></li>}
    </ul>
    </> : null}
    {link ? <>
      <div className="oc-sv5h-sec">{t('plugins-studio.v5OpenLinkTitle')}</div>
      <p className="oc-sv5m__soon">{t('plugins-studio.v5OpenLinkHint')}</p>
      <form className="oc-sv5m__row" onSubmit={submitLink}>
        <input className="oc-sv5m__field" data-studio="share-link-address" value={address} onChange={e => setAddress(e.target.value)} disabled={busy}
          autoComplete="off" spellCheck={false} placeholder={t('plugins-studio.v5LinkPlaceholder')} aria-label={t('plugins-studio.v5LinkPlaceholder')} />
        <button type="submit" className="oc-sv5m__go" data-studio="share-link-open" disabled={busy || !address.trim()}>{t('plugins-studio.v5LinkOpen')}</button>
      </form>
    </> : null}
    {note ? <p className="oc-sv5m__note" role="status">{note}</p> : null}
  </StudioModal>;
}

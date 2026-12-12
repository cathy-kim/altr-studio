import { useEffect, useRef, useState } from 'react';
import { t } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { WorkIcon } from '../work/WorkIcons.tsx';
import type { Coedit } from './useCoedit.tsx';
import './team.css';

/**
 * 편집 중 안내: 고른 노드를 남이 잡고 있으면 노드 위 안내 칸. 내용은 보기만으로 열려 있고(폼이 잠긴다),
 * "끝나면 알림" 을 누르면 그 사람이 끝냈을 때 알린다. 끝났다는 알림에서 바로 다시 연다.
 */
export function LockNotice({ coedit, onOpen }: { readonly coedit: Coedit; readonly onOpen: (node: string) => void }) {
  const [watched, setWatched] = useState(false);
  const [hidden, setHidden] = useState<string>();
  if (coedit.released) return <div className="oc-ws-notice" role="status" data-studio="lock-released">
    <WorkIcon name="refresh" size={15} />
    <span>{t('studio-team.lockReleased', { name: coedit.released.name })}</span>
    <button type="button" data-studio="lock-released-open" onClick={() => { onOpen(coedit.released!.node); coedit.dismissReleased(); setWatched(false); }}>{t('studio-team.open')}</button>
    <button type="button" aria-label={t('studio-team.close')} onClick={() => { coedit.dismissReleased(); setWatched(false); }}><WorkIcon name="x" size={13} /></button>
  </div>;
  if (!coedit.lockedName || hidden === coedit.lockedName) return null;
  return <div className="oc-ws-notice" role="status" aria-label={t('studio-team.lockTitle', { name: coedit.lockedName })} data-studio="lock-notice">
    <WorkIcon name="shield" size={15} />
    <span><b>{t('studio-team.lockTitle', { name: coedit.lockedName })}</b><small>{watched ? t('studio-team.lockWatching') : t('studio-team.lockViewOnly')}</small></span>
    <button type="button" data-studio="lock-view" onClick={() => setHidden(coedit.lockedName)}>{t('studio-team.lockViewOpen')}</button>
    <button type="button" data-studio="lock-watch" disabled={watched} onClick={() => { coedit.watch(); setWatched(true); }}>{t('studio-team.lockWatch')}</button>
    <button type="button" data-studio="lock-notice-close" aria-label={t('studio-team.close')} onClick={() => setHidden(coedit.lockedName)}><WorkIcon name="x" size={13} /></button>
  </div>;
}

/**
 * 요청 줄: 보기만 멤버의 편집 권한 요청, 편집 멤버(작품 소유자 아님)의 마켓 올리기 요청. 이유 한 줄과 요청 버튼이고,
 * 보냈거나 이미 대기 중이면(sent) 버튼 대신 보낸 상태를 보인다.
 */
function RequestBar({ reason, label, sentText, sent, ask, name, bar }: {
  readonly reason: string; readonly label: string; readonly sentText: string; readonly sent: boolean; readonly ask: () => Promise<void>; readonly name: string; readonly bar: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const done = useRef<HTMLSpanElement>(null);
  const asked = useRef(false);
  // 버튼이 보낸 상태로 바뀌면 포커스가 사라지지 않게 그 상태로 옮긴다(처음부터 대기 중이면 옮기지 않는다).
  useEffect(() => { if (sent && asked.current) done.current?.focus(); }, [sent]);
  const send = () => { asked.current = true; setBusy(true); setError(undefined); void ask().catch(failure => setError(errorText(failure))).finally(() => setBusy(false)); };
  return <div className="oc-sv5__ro-note oc-ws-viewonly" role="note" data-studio={bar}>
    <span>{reason}</span>
    {sent ? <span ref={done} tabIndex={-1} className="oc-ws-viewonly__sent" role="status" data-studio={name + 'ed'}>{sentText}</span>
      : <button type="button" data-studio={name} disabled={busy} onClick={send}>{label}</button>}
    {error ? <span role="alert">{error}</span> : null}
  </div>;
}

/** 보기만: 고칠 수 없다는 한 줄과 편집 권한 요청. 요청하면 "요청을 보냈어요" 로 바뀐다. */
export function ViewOnlyBar({ coedit, reason }: { readonly coedit: Coedit; readonly reason: string }) {
  const [sent, setSent] = useState(false);
  return <RequestBar name="edit-request" bar="view-only" reason={reason} label={t('studio-team.editRequest')} sentText={t('studio-team.editRequested')} sent={sent}
    ask={async () => { await coedit.requestEdit(); setSent(true); }} />;
}

/** 편집 멤버(작품 소유자 아님): 마켓 올리기는 소유자 몫이라는 한 줄과 올리기 요청. 보기만 줄과 같은 자리·모양이다. */
export function PublishRequestBar({ coedit }: { readonly coedit: Coedit }) {
  return <RequestBar name="publish-request" bar="publish-request-bar" reason={t('studio-team.publishOwnerNote')} label={t('studio-team.publishRequest')}
    sentText={t('studio-team.publishRequested')} sent={coedit.publishPending} ask={coedit.requestPublish} />;
}

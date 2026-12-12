import { useCallback, useEffect, useState } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import type { WorldPublishApi, WorldPublishCode, WorldPublishError, WorldPublishFailure, WorldPublishSubmission } from '../../../../studio-context.ts';
import { TIER_REQUIRED, type WorldGameState } from './game/game-model.ts';
import { errorText } from './game/fields.tsx';
import './game/game.css';

// 연결 계약(WorldPublishApi 등)은 앱이 Studio 컨텍스트에 넣는 몫이라 studio-context.ts 에 둔다. 이 화면을 import 하던 곳을 위해 다시 내보낸다.
export type { WorldPublishApi, WorldPublishCode, WorldPublishFailure, WorldPublishSubmission };

export interface WorldPublishBarProps {
  readonly api: WorldPublishApi;
  /** 작품 id. 작품마다 World 초안 하나를 쓴다. */
  readonly workId: string;
  readonly state: WorldGameState;
  /** 오류 칸으로 옮겨 간다. */
  readonly onJump?: (path: string) => void;
}

const p = (key: string, params?: Parameters<typeof t>[1]): string => t(`studio-world-publish.${key}`, params);
type Auth = 'loading' | 'off' | 'signedOut' | 'signingIn' | 'signedIn';
type Notice = { kind: 'alert'; code: WorldPublishCode; errors: readonly WorldPublishError[] } | { kind: 'status'; text: string };
const STATUS_KEY = { approved: 'statusApproved', pending: 'statusPending', rejected: 'statusRejected' } as const;
const statusText = (row: WorldPublishSubmission) => p(STATUS_KEY[row.status], { name: row.name });

/** World 게임 검사 칸 아래의 올리기 줄: 로그인, 시험 플레이(내 초안 미리보기), 공개 신청, 내 제출·내리기. */
export function WorldPublishBar({ api, workId, state, onJump }: WorldPublishBarProps) {
  const { locale } = useI18n();
  const [auth, setAuth] = useState<Auth>('loading');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'submit' | 'overwrite' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [rows, setRows] = useState<readonly WorldPublishSubmission[] | null>(null);
  const [resendable, setResendable] = useState(false);

  const refresh = useCallback(async () => {
    const status = await api.status().catch(() => ({ configured: true, signedIn: false }));
    setAuth(!status.configured ? 'off' : status.signedIn ? 'signedIn' : 'signedOut');
  }, [api]);
  useEffect(() => { void refresh(); }, [refresh]);

  const fail = async (failure: WorldPublishFailure) => {
    setNotice({ kind: 'alert', code: failure.code, errors: failure.errors ?? [] });
    if (failure.code === 'login_required' || failure.code === 'invite_required') await refresh();
  };
  /** 한 번에 한 요청만. 진행 중에는 버튼을 잠근다. */
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await work(); } catch { await fail({ ok: false, code: 'unavailable' }); } finally { setBusy(false); }
  };
  const loadRows = async () => {
    const listed = await api.submissions();
    if (listed.ok) setRows(listed.submissions); else await fail(listed);
  };

  const signIn = () => {
    setNotice(null);
    setAuth('signingIn');
    void api.signIn().then(async result => {
      if (!result.ok) await fail(result);
      await refresh();
    }, () => refresh());
  };
  const preview = (overwrite: boolean) => run(async () => {
    setConfirm(null);
    setNotice(null);
    const result = await api.preview(workId, state.world ?? state.doc, overwrite);
    if (result.ok) setNotice({ kind: 'status', text: p('previewOpened') });
    else if (result.code === 'conflict') setConfirm('overwrite');
    else await fail(result);
  });
  const submit = (resend: boolean) => run(async () => {
    setConfirm(null);
    setNotice(null);
    const result = await api.submit(state.world, resend);
    if (result.ok) {
      setResendable(false);
      setNotice({ kind: 'status', text: statusText(result.submission) });
      if (rows) await loadRows();
      return;
    }
    await fail(result);
    // 들어갔는지 모를 때는 내 제출을 바로 보여 주고, 다시 보낼지는 사용자가 고른다.
    if (result.code === 'unconfirmed') { setResendable(true); await loadRows(); }
  });
  const toggleRows = () => rows ? setRows(null) : void run(loadRows);
  const unpublish = (id: number) => run(async () => {
    const result = await api.unpublish(id);
    if (!result.ok) await fail(result);
    await loadRows();
  });

  if (auth === 'loading') return null;
  if (auth === 'off') return <p className="wg-empty">{p('notConfigured')}</p>;

  const previewBlocked = busy || state.errors.some(error => error.code !== TIER_REQUIRED);
  return <section className="wg-group" aria-labelledby="wg-publish-title">
    <header className="wg-group__head">
      <b id="wg-publish-title">{p('title')}</b>
      {auth === 'signedIn' && <button type="button" className="studio-mini" disabled={busy} onClick={() => void run(async () => { await api.signOut(); await refresh(); })}>{p('signOut')}</button>}
    </header>
    <div className="wg-group__body">
      {auth === 'signedOut' && <>
        <p className="wg-empty">{p('signedOut')}</p>
        <button type="button" className="studio-mini wg-start" onClick={signIn}>{p('signIn')}</button>
      </>}
      {auth === 'signingIn' && <div className="wg-export">
        <small role="status">{p('signingIn')}</small>
        <button type="button" className="studio-mini" onClick={() => void api.cancelSignIn()}>{p('cancel')}</button>
      </div>}
      {auth === 'signedIn' && <>
        <div className="wg-export">
          <button type="button" className="studio-mini" disabled={previewBlocked} onClick={() => void preview(false)} title={p('previewHint')}>{p('preview')}</button>
          <button type="button" className="studio-mini" disabled={busy || state.exportDisabled} onClick={() => setConfirm('submit')}>{p('submit')}</button>
          <button type="button" className="studio-mini" disabled={busy} aria-pressed={rows !== null} onClick={toggleRows}>{p('mySubmissions')}</button>
          {busy && <small role="status">{p('working')}</small>}
          {!busy && previewBlocked && <small role="status">{p('previewBlocked')}</small>}
        </div>
        {confirm === 'submit' && <div className="wg-export">
          <small>{p('submitConfirm')}</small>
          <button type="button" className="studio-mini" onClick={() => void submit(false)}>{p('send')}</button>
          <button type="button" className="studio-mini" onClick={() => setConfirm(null)}>{p('cancel')}</button>
        </div>}
        {confirm === 'overwrite' && <div className="wg-export">
          <small>{p('err_conflict')}</small>
          <button type="button" className="studio-mini" onClick={() => void preview(true)}>{p('overwrite')}</button>
          <button type="button" className="studio-mini" onClick={() => setConfirm(null)}>{p('cancel')}</button>
        </div>}
      </>}
      {notice?.kind === 'status' && <small role="status">{notice.text}</small>}
      {notice?.kind === 'alert' && <div role="alert" className="wg-field__error">
        {p(`err_${notice.code}`)}
        {notice.errors.length > 0 && <ul className="wg-errors">
          {notice.errors.map((error, index) => <li key={`${error.path}-${error.code}-${index}`}>
            {onJump && error.path
              ? <button type="button" className="wg-error" onClick={() => onJump(error.path)}><code>{error.path}</code> <span className="wg-error__code">{errorText(error, locale)}</span></button>
              : <span className="wg-error"><code>{error.path || '/'}</code> <span className="wg-error__code">{errorText(error, locale)}</span></span>}
          </li>)}
        </ul>}
      </div>}
      {resendable && auth === 'signedIn' && <button type="button" className="studio-mini wg-start" disabled={busy} onClick={() => void submit(true)}>{p('resend')}</button>}
      {rows !== null && auth === 'signedIn' && (rows.length === 0
        ? <p className="wg-empty">{p('noSubmissions')}</p>
        : <ul className="wg-errors" aria-label={p('mySubmissions')}>
          {rows.map(row => <li key={row.id} className="wg-error-row">
            <span>{statusText(row)}</span>
            {row.status === 'rejected' && row.reviewReason && row.reviewReason !== 'withdrawn' && <small>{row.reviewReason}</small>}
            {row.status !== 'rejected' && <button type="button" className="studio-mini" disabled={busy} aria-label={`${p('unpublish')}: ${row.name}`}
              onClick={() => void unpublish(row.id)}>{p('unpublish')}</button>}
          </li>)}
        </ul>)}
    </div>
  </section>;
}

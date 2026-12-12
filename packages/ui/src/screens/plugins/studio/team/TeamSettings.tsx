import { useEffect, useRef, useState } from 'react';
import type { StudioWorkspaceApi, WorkEditRequest, WorkspaceDetail, WorkspaceMember, WorkspaceRole, WorkspaceSummary, WorkspaceWork } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { errorCode, errorText } from '../../../../labels.ts';
import { Alert } from '../../../../parts/Alert.tsx';
import { Button } from '../../../../parts/Button.tsx';
import { Dialog } from '../../../../parts/Dialog.tsx';
import { IconButton } from '../../../../parts/IconButton.tsx';
import { Popover } from '../../../../parts/Popover.tsx';
import { Skeleton } from '../../../../parts/Skeleton.tsx';
import { EmailChips, looksLikeEmail } from '../modals/EmailChips.tsx';
import { RemoveMemberDialog } from './RemoveMemberDialog.tsx';
import { ROLES, RolePicker, roleLabel } from './RolePicker.tsx';
import { isLastAdmin } from './team-model.ts';
import { WorkspaceTable, type TableColumn } from './WorkspaceTable.tsx';
import { agoText } from './WorkspaceActivity.tsx';

export interface TeamSettingsProps {
  readonly api: StudioWorkspaceApi;
  readonly workspace: WorkspaceSummary;
  readonly onBack: () => void;
  /** 이름·로고가 바뀌었을 때(사이드바 전환기가 다시 읽는다). */
  readonly onChanged: () => void;
  /** 나 자신을 내보내 더 볼 수 없을 때. */
  readonly onLeft: () => void;
  /** 요청 칸의 "작품 열기"(올리기 요청을 허락한 뒤). 없으면 링크를 그리지 않는다. */
  readonly onOpenWork?: (packId: string) => void;
  readonly now?: number;
}

/** 워크스페이스 설정: 일반(이름·로고) · 멤버(초대 → 멤버 표: 역할 선택·더보기 내보내기 / 초대 대기: 다시 보내기·취소 → 요청). */
export function TeamSettings({ api, workspace, onBack, onChanged, onLeft, onOpenWork, now = Date.now() }: TeamSettingsProps) {
  const [tab, setTab] = useState<'members' | 'general'>('members');
  const [detail, setDetail] = useState<WorkspaceDetail | null>(null);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<Note>();
  /** 초대 대기 행의 역할 바꾸기: 새 링크로 다시 보내야 해서 먼저 확인한다. */
  const [reinvite, setReinvite] = useState<{ member: WorkspaceMember; role: WorkspaceRole } | null>(null);
  const [removing, setRemoving] = useState<WorkspaceMember | null>(null);
  const admin = workspace.role === 'admin';
  const noteRef = useRef<HTMLDivElement>(null);
  // 요청을 결정한 뒤에는 결과 안내로 포커스를 옮긴다(누른 행이 사라져 포커스를 잃지 않게).
  useEffect(() => { if (note?.focus) noteRef.current?.focus(); }, [note]);
  useEffect(() => {
    let live = true;
    void api.get(workspace.id).then(next => { if (live) setDetail(next); }, failure => { if (live) setError(errorText(failure)); });
    return () => { live = false; };
  }, [api, workspace.id]);
  const act = async (work: () => Promise<WorkspaceDetail | null>, done?: string) => {
    setNote(undefined);
    try {
      const next = await work();
      if (next) setDetail(next);
      setNote(done ? { tone: 'info', text: done } : undefined);
    } catch (failure) { setNote({ tone: 'danger', text: errorText(failure) }); }
  };
  const members = detail?.members ?? [];
  const columns: TableColumn<WorkspaceMember>[] = [
    { key: 'name', header: t('studio-team.colName'), primary: true, cell: member => <span className="oc-ws-title">
      <span className="oc-ws-mark" aria-hidden="true">{member.name.slice(0, 1)}</span><b>{member.name}</b>
      {member.kind === 'invite' ? <span className="oc-ws-badge" data-status="invite">{t('studio-team.invitePending')}</span> : null}
    </span> },
    { key: 'role', header: t('studio-team.colRole'), cell: member => admin
      ? <><select className="oc-ws-select" data-studio="ws-member-role" aria-label={t('studio-team.roleFor', { name: member.name })} value={member.role}
        disabled={member.kind === 'member' && isLastAdmin(members, member.id)} title={member.kind === 'member' && isLastAdmin(members, member.id) ? t('studio-team.lastAdminRole') : undefined}
        onChange={event => {
          const role = event.target.value as WorkspaceRole;
          if (member.kind === 'invite') setReinvite({ member, role });
          else void act(() => api.setRole(workspace.id, member.id, role), t('studio-team.roleChanged', { name: member.name }));
        }}>
        {ROLES.map(role => <option key={role} value={role}>{roleLabel(role)}</option>)}
      </select>{member.kind === 'member' && isLastAdmin(members, member.id) ? <small className="oc-ws-hint" data-studio="ws-last-admin-role">{t('studio-team.lastAdminRole')}</small> : null}</>
      : <span>{roleLabel(member.role)}</span> },
    { key: 'when', header: t('studio-team.colWhen'), hide: 'compact', cell: member => <span className="oc-ws-muted">
      {member.kind === 'invite' && member.expiresAt ? t('studio-team.inviteDaysLeft', { count: Math.max(0, Math.ceil((member.expiresAt - now) / 86_400_000)) })
        : member.addedAt ? agoText(member.addedAt, now) : ''}
    </span> },
    { key: 'more', header: '', cell: member => admin ? <MemberMenu member={member}
      onResend={() => { void act(() => api.resendInvite(workspace.id, member.id), t('studio-team.resent')); }}
      onCancel={() => { void act(() => api.cancelInvite(workspace.id, member.id)); }}
      onRemove={() => setRemoving(member)} /> : null },
  ];
  return <div className="oc-ws-home" data-studio="ws-settings">
    <header className="oc-ws-head">
      <button type="button" className="oc-ws-link" data-studio="ws-back" onClick={onBack}>{t('studio-team.backHome', { team: workspace.name })}</button>
      <h1>{t('studio-team.settings')}</h1>
    </header>
    <div className="oc-ws-tabs" role="tablist" aria-label={t('studio-team.settings')}>
      {(['members', 'general'] as const).map(id => <button key={id} type="button" role="tab" aria-selected={tab === id} data-studio="ws-settings-tab" data-value={id}
        onClick={() => setTab(id)}>{t('studio-team.tab_' + id)}</button>)}
    </div>
    {note ? <div ref={noteRef} tabIndex={-1} data-studio="ws-note"><Alert tone={note.tone}>{note.text}
      {note.open && onOpenWork ? <> <button type="button" className="oc-ws-link" data-studio="ws-request-open" onClick={() => onOpenWork(note.open!)}>{t('studio-team.openWork')}</button></> : null}
    </Alert></div> : null}
    {error ? <Alert tone="danger">{error}</Alert> : null}
    {!detail && !error ? <div className="oc-ws-skeleton" aria-busy="true">{[0, 1, 2].map(row => <Skeleton key={row} className="h-11 w-full" />)}</div> : null}
    {detail && tab === 'members' ? <div role="tabpanel" className="oc-ws-stack">
      {admin ? <InviteRow onInvite={(emails, role) => act(async () => {
        const sent = await api.invite(workspace.id, emails, role);
        return { workspace: sent.workspace, members: sent.members };
      }, t('studio-team.invitesSent', { count: emails.length }))} /> : null}
      <WorkspaceTable label={t('studio-team.tab_members')} name="ws-member" columns={columns} rows={members} rowKey={member => member.kind + ':' + member.id} />
      <Requests api={api} workspace={workspace} onNote={setNote}
        onRoleChanged={() => { onChanged(); void api.get(workspace.id).then(setDetail, () => undefined); }} />
    </div> : null}
    {detail && tab === 'general' ? <General workspace={detail.workspace} admin={admin}
      onSave={change => act(async () => {
        let next: WorkspaceDetail | null = null;
        // 이름만 바뀌고 로고에서 실패해도 사이드바 전환기는 새 이름을 읽게 한다.
        try {
          if (change.name !== undefined) next = await api.rename(workspace.id, change.name);
          if (change.logoUrl !== undefined) next = await api.setLogo(workspace.id, change.logoUrl);
        } finally { onChanged(); }
        return next;
      }, t('studio-team.saved'))} /> : null}
    {reinvite ? <Dialog open title={t('studio-team.reinviteTitle')} onClose={() => setReinvite(null)} actions={<>
      <Button onClick={() => setReinvite(null)}>{t('studio-team.cancel')}</Button>
      <Button variant="accent" data-studio="ws-reinvite-go" onClick={() => {
        const { member, role } = reinvite;
        setReinvite(null);
        void act(() => api.resendInvite(workspace.id, member.id, role), t('studio-team.reinviteDone', { email: member.name, role: roleLabel(role) }));
      }}>{t('studio-team.reinviteGo')}</Button>
    </>}>
      <p className="oc-ws-muted" data-studio="ws-reinvite">{t('studio-team.reinviteBody', { email: reinvite.member.name, role: roleLabel(reinvite.role) })}</p>
    </Dialog> : null}
    {removing ? <RemoveMemberDialog member={removing} teamName={workspace.name} lastAdmin={isLastAdmin(members, removing.id)} onClose={() => setRemoving(null)}
      onConfirm={async () => {
        const next = await api.removeMember(workspace.id, removing.id);
        setRemoving(null);
        if (next) { setDetail(next); setNote({ tone: 'info', text: t('studio-team.removed', { name: removing.name }) }); } else onLeft();
      }} /> : null}
  </div>;
}

function InviteRow({ onInvite }: { readonly onInvite: (emails: string[], role: WorkspaceRole) => Promise<void> }) {
  const [emails, setEmails] = useState<string[]>([]);
  const [role, setRole] = useState<WorkspaceRole>('edit');
  const [busy, setBusy] = useState(false);
  const ok = emails.length > 0 && emails.every(looksLikeEmail);
  return <div className="oc-ws-invite" data-studio="ws-invite">
    <EmailChips value={emails} onChange={setEmails} label={t('studio-team.emailPlaceholder')} disabled={busy} />
    <RolePicker value={role} onChange={setRole} disabled={busy} />
    <Button variant="accent" data-studio="ws-invite-send" disabled={busy || !ok}
      onClick={() => { setBusy(true); void onInvite(emails, role).then(() => setEmails([])).finally(() => setBusy(false)); }}>{t('studio-team.inviteSend')}</Button>
  </div>;
}

function MemberMenu({ member, onResend, onCancel, onRemove }: {
  readonly member: WorkspaceMember; readonly onResend: () => void; readonly onCancel: () => void; readonly onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const close = (run: () => void) => () => { setOpen(false); run(); };
  return <div className="oc-ws-more">
    <IconButton icon="more" size="sm" label={t('studio-team.moreFor', { title: member.name })} data-studio="ws-member-more" aria-expanded={open} onClick={() => setOpen(value => !value)} />
    <Popover open={open} onClose={() => setOpen(false)} label={t('studio-team.moreFor', { title: member.name })}>
      <div className="oc-ws-menu">
        {member.kind === 'invite' ? <>
          <button type="button" data-studio="ws-invite-resend" onClick={close(onResend)}>{t('studio-team.resend')}</button>
          <button type="button" data-studio="ws-invite-cancel" onClick={close(onCancel)}>{t('studio-team.cancelInvite')}</button>
        </> : <button type="button" className="oc-ws-danger" data-studio="ws-member-remove" onClick={close(onRemove)}>{t('studio-team.remove')}</button>}
      </div>
    </Popover>
  </div>;
}

function General({ workspace, admin, onSave }: {
  readonly workspace: WorkspaceSummary; readonly admin: boolean; readonly onSave: (change: { name?: string; logoUrl?: string | null }) => Promise<void>;
}) {
  const [name, setName] = useState(workspace.name);
  const [logo, setLogo] = useState(workspace.logoUrl ?? '');
  const badLogo = logo.trim() !== '' && !/^https:\/\//.test(logo.trim());
  const change = {
    ...(name.trim() && name.trim() !== workspace.name ? { name: name.trim() } : {}),
    ...(logo.trim() !== (workspace.logoUrl ?? '') ? { logoUrl: logo.trim() || null } : {}),
  };
  return <div role="tabpanel" className="oc-ws-form" data-studio="ws-general">
    <label className="oc-ws-field"><span>{t('studio-team.name')}</span>
      <input maxLength={80} value={name} readOnly={!admin} onChange={event => setName(event.target.value)} />
    </label>
    <label className="oc-ws-field"><span>{t('studio-team.logo')}</span>
      <input type="url" value={logo} readOnly={!admin} data-invalid={badLogo || undefined} placeholder="https://" onChange={event => setLogo(event.target.value)} />
      {badLogo ? <small role="alert">{t('studio-team.logoHttps')}</small> : null}
    </label>
    {admin ? <div className="oc-ws-row"><Button variant="accent" data-studio="ws-general-save" disabled={badLogo || !Object.keys(change).length}
      onClick={() => { void onSave(change); }}>{t('studio-team.save')}</Button></div> : <p className="oc-ws-muted">{t('studio-team.adminOnly')}</p>}
  </div>;
}

type Grant = 'work' | 'workspace';
/** 설정 화면 위 안내. open 은 "작품 열기" 를 붙일 팩 id(올리기 요청을 허락한 뒤), focus 는 안내로 포커스를 옮길지. */
type Note = { tone: 'info' | 'danger'; text: string; open?: string; focus?: boolean };
/** 결정 거절 코드별 문구. 그 밖에는 서버 문구를 그대로 보인다. */
const DECIDE_ERRORS: Record<string, string> = { share_owner_only: 'decideOwnerOnly', workspace_admin_only: 'decideAdminOnly', not_found: 'requestGone' };

/**
 * 멤버 탭 맨 아래 요청 칸: 대기 중인 편집 권한·마켓 올리기 요청을 보고 허락·거절한다. 0개면 그리지 않는다(멤버 탭에 들어올 때마다 다시 읽는다).
 * 편집 요청은 관리자·작품 소유자가 정하고(기본 "이 작품만 편집", 팀 역할 올리기는 관리자만·공개 범위가 비공개인 작품은 빼고), 올리기 요청은 작품 소유자만 정한다.
 * 올리기를 허락해도 게시하지 않는다: 소유자에게 올리기에서 심사를 거쳐 게시한다고 알리고 작품 열기를 건넨다.
 */
function Requests({ api, workspace, onNote, onRoleChanged }: {
  readonly api: StudioWorkspaceApi; readonly workspace: WorkspaceSummary; readonly onNote: (note: Note | undefined) => void; readonly onRoleChanged: () => void;
}) {
  const [requests, setRequests] = useState<WorkEditRequest[]>([]);
  const [works, setWorks] = useState<WorkspaceWork[]>([]);
  const [grants, setGrants] = useState<Record<string, Grant>>({});
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const admin = workspace.role === 'admin';
  const reload = async () => {
    const [list, rows] = await Promise.allSettled([api.requests(workspace.id), api.works(workspace.id)]);
    if (list.status === 'fulfilled') setRequests(list.value.filter(item => item.status === 'pending'));
    if (rows.status === 'fulfilled') setWorks(rows.value);
    setFailed(list.status === 'rejected' || rows.status === 'rejected');
  };
  useEffect(() => { void reload(); }, [api, workspace.id, tick]);
  if (failed) return <section className="oc-ws-requests" data-studio="ws-requests-error"><Alert tone="danger"
    action={<Button data-studio="ws-requests-retry" onClick={() => setTick(value => value + 1)}>{t('studio-team.retry')}</Button>}>{t('studio-team.requestsLoadFailed')}</Alert></section>;
  if (requests.length === 0) return null;
  const workOf = (request: WorkEditRequest) => works.find(work => work.workId === request.workId);
  const mark = (id: string, on: boolean) => setBusy(set => { const next = new Set(set); if (on) next.add(id); else next.delete(id); return next; });
  const decide = async (request: WorkEditRequest, decision: 'approve' | 'decline') => {
    if (busy.has(request.id)) return;
    const grant = request.kind === 'edit' && admin ? grants[request.id] ?? 'work' : undefined;
    const work = workOf(request);
    const name = request.requester;
    mark(request.id, true);
    onNote(undefined);
    try {
      await (grant ? api.decide(workspace.id, request.id, decision, grant) : api.decide(workspace.id, request.id, decision));
      setRequests(list => list.filter(item => item.id !== request.id));
      if (decision === 'decline') onNote({ tone: 'info', text: t('studio-team.requestDeclined', { name }), focus: true });
      else if (request.kind === 'publish') onNote({ tone: 'info', text: t('studio-team.publishApproved', { title: work?.title ?? '' }), focus: true, ...(work ? { open: work.packId } : {}) });
      else {
        onNote({ tone: 'info', text: t('studio-team.requestApproved', { name }), focus: true });
        if (grant === 'workspace') onRoleChanged();
      }
    } catch (failure) {
      const key = DECIDE_ERRORS[errorCode(failure) ?? ''];
      onNote({ tone: key === 'requestGone' ? 'info' : 'danger', text: key ? t('studio-team.' + key) : errorText(failure), focus: true });
      // 남이 먼저 정했거나 권한이 바뀌었을 수 있어 목록을 다시 맞춘다.
      await reload().catch(() => undefined);
    } finally { mark(request.id, false); }
  };
  const columns: TableColumn<WorkEditRequest>[] = [
    { key: 'who', header: t('studio-team.colRequester'), primary: true, cell: request => <span className="oc-ws-title">
      <span className="oc-ws-mark" aria-hidden="true">{request.requester.slice(0, 1)}</span><b>{request.requester}</b>
      <span className="oc-ws-badge">{t('studio-team.requestKind_' + request.kind)}</span>
    </span> },
    { key: 'work', header: t('studio-team.colWork'), cell: request => workOf(request)?.title ?? '' },
    { key: 'decide', header: t('studio-team.colDecide'), srOnly: true, cell: request => {
      const work = workOf(request);
      const owner = work?.access === 'owner';
      const label = { name: request.requester, kind: t('studio-team.requestKind_' + request.kind), title: work?.title ?? '' };
      const off = busy.has(request.id);
      if (request.kind === 'publish' ? !owner : !owner && !admin) return <span className="oc-ws-muted" data-studio="ws-request-wait">
        {t(request.kind === 'publish' ? 'studio-team.ownerDecides' : 'studio-team.adminDecides')}</span>;
      // 비공개(members) 작품은 팀 역할을 올려도 열리지 않아 "이 작품만 편집" 만 둔다.
      return <span className="oc-ws-row oc-ws-decide">
        {request.kind === 'edit' && admin && work?.visibility !== 'members' ? <select className="oc-ws-select" data-studio="ws-request-grant" disabled={off}
          aria-label={t('studio-team.grantFor', label)} value={grants[request.id] ?? 'work'}
          onChange={event => setGrants(map => ({ ...map, [request.id]: event.target.value as Grant }))}>
          <option value="work">{t('studio-team.grantWork')}</option>
          <option value="workspace">{t('studio-team.grantWorkspace')}</option>
        </select> : null}
        <Button variant="accent" data-studio="ws-request-approve" disabled={off} aria-label={t('studio-team.approveFor', label)}
          onClick={() => { void decide(request, 'approve'); }}>{t('studio-team.approve')}</Button>
        <Button data-studio="ws-request-decline" disabled={off} aria-label={t('studio-team.declineFor', label)}
          onClick={() => { void decide(request, 'decline'); }}>{t('studio-team.decline')}</Button>
      </span>;
    } },
  ];
  return <section className="oc-ws-stack oc-ws-requests" data-studio="ws-requests" aria-label={t('studio-team.requestsTitle')}>
    <h2>{t('studio-team.requestsTitle')} <span>{requests.length}</span></h2>
    <WorkspaceTable label={t('studio-team.requestsTitle')} name="ws-request" columns={columns} rows={requests} rowKey={request => request.id} />
  </section>;
}

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { StudioShareState, WorkShareRole } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import type { Participant } from '../top/StudioTop.tsx';
import { TopIcon } from '../top/TopIcons.tsx';
import { useMobileViewport } from '../../../../layout/mobile-viewport.ts';
import { Sheet } from '../../../../parts/Sheet.tsx';
import { EmailChips, looksLikeEmail, splitEmails } from './EmailChips.tsx';
import { ShareLinkSection, type LinkShare } from './ShareLinkSection.tsx';
import { StudioModal } from './StudioModal.tsx';
import { VisibilityPicker, type VisibilityShare } from './VisibilityPicker.tsx';

/** The work-share calls the modal needs. Each returns the new share state of the work. */
export interface InviteShare {
  readonly state: StudioShareState;
  invite(email: string, role: WorkShareRole): Promise<StudioShareState>;
  setRole(kind: 'member' | 'invite', id: string, role: WorkShareRole): Promise<StudioShareState>;
  revoke(kind: 'member' | 'invite', id: string): Promise<StudioShareState>;
  /** Called with the new state after every change, so the top bar faces follow. */
  onState(state: StudioShareState): void;
}

interface SharePanelProps {
  /** The signed-in owner. */
  readonly me: Participant;
  /** Set only for a work published as unlisted or public. */
  readonly previewLink?: string;
  /** Present when the server announces work sharing; without it the email row stays "coming soon". */
  readonly share?: InviteShare;
  /** Present for the owner when the server announces view-only links; adds the "view-only link" section. */
  readonly link?: LinkShare;
  /** 팀 작품일 때 공개 범위(비공개·팀). 없으면(워크스페이스 꺼짐·개인 작품) 예전처럼 링크 칸만 둔다. */
  readonly visibility?: VisibilityShare;
  /** 서버가 보기 전용 링크를 알리는지. 꺼져 있으면 사다리에 링크 칸을 두지 않는다. */
  readonly linkOn?: boolean;
  readonly onCopyLink: (link: string) => void | Promise<void>;
  readonly onClose: () => void;
}

const roleLabel = (role: WorkShareRole) => t(role === 'edit' ? 'plugins-studio.v5RoleEdit' : 'plugins-studio.v5RoleView');

/**
 * 공유 패널: 초대 줄(이메일 칩·역할) → 접근 권한이 있는 사람 → 공개 범위 사다리(비공개·팀·링크) → 미리보기 링크.
 * 서버가 공유를 알리면 소유자는 이메일로 초대하고 역할을 바꾸고 사람·초대를 뺀다. 다른 사람은 목록만 본다.
 * 공유가 꺼져 있으면 이메일 줄은 꺼진 채 "준비 중" 으로 두고 미리보기 링크 복사만 한다. 900 미만은 바텀 시트로 연다.
 */
export function SharePanel({ me, previewLink, share, link, visibility, linkOn = Boolean(link), onCopyLink, onClose }: SharePanelProps) {
  useI18n();
  const soonId = useId();
  const [note, setNote] = useState<string>();
  const [emails, setEmails] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  // 보낼 주소: 칩과 아직 칩이 되지 않은 입력(입력하고 바로 초대를 누른 경우).
  const pending = [...emails, ...splitEmails(draft).filter(address => !emails.includes(address))];
  const ready = pending.length > 0 && pending.every(looksLikeEmail);
  const [role, setRole] = useState<WorkShareRole>('edit');
  const [busy, setBusy] = useState(false);
  const on = share?.state.enabled === true;
  const owner = on && (share.state.access === undefined || share.state.access === 'owner');
  const copy = async () => {
    if (!previewLink) return;
    try {
      await onCopyLink(previewLink);
      setNote(t('plugins-studio.v5PreviewLinkCopied'));
    } catch (error) {
      setNote(errorText(error));
    }
  };
  const act = async (work: () => Promise<StudioShareState>, done?: string) => {
    if (!share || busy) return;
    setBusy(true);
    try {
      share.onState(await work());
      setNote(done);
    } catch (error) {
      setNote(errorText(error));
    } finally { setBusy(false); }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!share || !ready) return;
    const list = pending;
    setDraft('');
    // 서버는 한 번에 한 주소를 받는다. 차례로 보내고, 실패하면 거기서 멈춰 보낸 주소만 칩에서 뺀다.
    let sent = 0;
    void act(async () => {
      let state = share.state;
      try {
        for (const address of list) { state = await share.invite(address, role); sent += 1; }
      } finally {
        setEmails(list.slice(sent));
        // 중간에 실패해도 이미 보낸 초대는 목록·위쪽 얼굴에 보이게 마지막 상태를 넘긴다.
        if (sent > 0 && sent < list.length) share.onState(state);
      }
      return state;
    }, list.length === 1 ? t('plugins-studio.v5InviteSent', { email: list[0]! }) : t('studio-team.invitesSent', { count: list.length }));
  };
  const members = on ? share.state.members ?? [] : [];
  const body = <>
    {owner ? <form className="oc-sv5m__row" data-studio="invite-email" onSubmit={submit}>
      <div className="oc-sv5m__chipsbox"><EmailChips value={emails} onChange={setEmails} draft={draft} onDraft={setDraft} label={t('plugins-studio.v5InvitePlaceholder')} disabled={busy} /></div>
      <select className="oc-sv5m__btn" data-studio="invite-role" value={role} aria-label={t('plugins-studio.v5RoleSelect')}
        onChange={e => setRole(e.target.value === 'view' ? 'view' : 'edit')} disabled={busy}>
        <option value="edit">{roleLabel('edit')}</option>
        <option value="view">{roleLabel('view')}</option>
      </select>
      <button type="submit" className="oc-sv5m__go" data-studio="invite-send" disabled={busy || !ready}>{t('plugins-studio.v5Invite')}</button>
    </form> : null}
    {!on ? <>
      <div className="oc-sv5m__row" data-studio="invite-email" data-off="">
        <input className="oc-sv5m__field" type="email" disabled aria-describedby={soonId} placeholder={t('plugins-studio.v5InvitePlaceholder')} aria-label={t('plugins-studio.v5InvitePlaceholder')} />
        <button type="button" className="oc-sv5m__btn" disabled>{t('plugins-studio.v5RoleEdit')}<TopIcon name="chevronDown" size={12} strokeWidth={2} /></button>
        <button type="button" className="oc-sv5m__go" disabled>{t('plugins-studio.v5Invite')}</button>
      </div>
      <p className="oc-sv5m__soon" id={soonId}><span>{t('plugins-studio.v5ComingSoon')}</span>{t('plugins-studio.v5InviteComingSoon')}</p>
    </> : <p className="oc-sv5m__soon" data-studio="invite-hint">{owner ? t('plugins-studio.v5InviteConflictNote') : t('plugins-studio.v5InviteMembersOnly')}</p>}
    <ul className="oc-sv5m__people" data-studio="invite-people">
      {members.length ? members.map(member => <li key={member.kind + member.id} data-studio="invite-member" data-kind={member.kind} data-access={member.access}>
        <i aria-hidden="true">{member.name.slice(0, 1)}</i>
        <span>{member.name}</span>
        {member.kind === 'owner' ? <small>{t('plugins-studio.v5Owner')}</small> : null}
        {member.kind === 'invite' ? <small data-studio="invite-pending">{t('plugins-studio.v5InvitePending')}</small> : null}
        {member.kind !== 'owner' && owner ? <>
          <select className="oc-sv5m__btn" data-studio="member-role" value={member.access} aria-label={t('plugins-studio.v5RoleSelect')} disabled={busy}
            onChange={e => { const next: WorkShareRole = e.target.value === 'view' ? 'view' : 'edit'; void act(() => share!.setRole(member.kind === 'invite' ? 'invite' : 'member', member.id, next)); }}>
            <option value="edit">{roleLabel('edit')}</option>
            <option value="view">{roleLabel('view')}</option>
          </select>
          <button type="button" className="oc-sv5m__act" data-studio="member-revoke" disabled={busy}
            onClick={() => { void act(() => share!.revoke(member.kind === 'invite' ? 'invite' : 'member', member.id)); }}>{t('plugins-studio.v5Revoke')}</button>
        </> : null}
        {member.kind !== 'owner' && !owner ? <small>{member.access === 'view' ? roleLabel('view') : roleLabel('edit')}</small> : null}
      </li>) : <li>
        {me.avatar ? <img src={me.avatar} alt="" /> : <i aria-hidden="true">{me.name.slice(0, 1)}</i>}
        <span>{me.name}</span><small>{t('plugins-studio.v5Owner')}</small>
      </li>}
    </ul>
    <div className="oc-sv5m__conn">
      <TopIcon name="link" />
      <span>{t('plugins-studio.v5LinkPreviewOnly')}</span>
      <button type="button" className="oc-sv5m__act" data-studio="invite-copy-link" disabled={!previewLink} onClick={() => { void copy(); }}>{t('plugins-studio.v5CopyLink')}</button>
    </div>
    {visibility ? <VisibilityPicker visibility={visibility} linkOn={linkOn} {...(link ? { link } : {})} onCopyLink={onCopyLink} />
      : link ? <ShareLinkSection link={link} onCopyLink={onCopyLink} /> : null}
    {note ? <p className="oc-sv5m__note" role="status">{note}</p> : null}
  </>;
  return <PanelFrame title={t('plugins-studio.v5InviteTitle')} onClose={onClose}>{body}</PanelFrame>;
}

/** 넓은 폭은 Studio 가운데 창(이동·크기 조정), 900 미만은 바텀 시트. */
function PanelFrame({ title, onClose, children }: { readonly title: string; readonly onClose: () => void; readonly children: ReactNode }) {
  const narrow = useMobileViewport();
  if (narrow) return <Sheet open title={title} onClose={onClose}><div className="oc-sv5m oc-sv5m--sheet" data-studio="share-panel">{children}</div></Sheet>;
  return <StudioModal title={title} name="share-panel" onClose={onClose}>{children}</StudioModal>;
}

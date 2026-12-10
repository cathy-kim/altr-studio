import { useId, useState, type FormEvent } from 'react';
import type { StudioShareState, WorkShareRole } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import type { Participant } from '../top/StudioTop.tsx';
import { TopIcon } from '../top/TopIcons.tsx';
import { ShareLinkSection, type LinkShare } from './ShareLinkSection.tsx';
import { StudioModal } from './StudioModal.tsx';

/** The work-share calls the modal needs. Each returns the new share state of the work. */
export interface InviteShare {
  readonly state: StudioShareState;
  invite(email: string, role: WorkShareRole): Promise<StudioShareState>;
  setRole(kind: 'member' | 'invite', id: string, role: WorkShareRole): Promise<StudioShareState>;
  revoke(kind: 'member' | 'invite', id: string): Promise<StudioShareState>;
  /** Called with the new state after every change, so the top bar faces follow. */
  onState(state: StudioShareState): void;
}

interface InviteModalProps {
  /** The signed-in owner. */
  readonly me: Participant;
  /** Set only for a work published as unlisted or public. */
  readonly previewLink?: string;
  /** Present when the server announces work sharing; without it the email row stays "coming soon". */
  readonly share?: InviteShare;
  /** Present for the owner when the server announces view-only links; adds the "view-only link" section. */
  readonly link?: LinkShare;
  readonly onCopyLink: (link: string) => void | Promise<void>;
  readonly onClose: () => void;
}

const roleLabel = (role: WorkShareRole) => t(role === 'edit' ? 'plugins-studio.v5RoleEdit' : 'plugins-studio.v5RoleView');

/**
 * Invite people to the work. When the server announces sharing the owner invites by email with an edit or view
 * role, changes roles and removes people or pending invites; other members see the list only. Without it the email
 * row is disabled and marked as coming soon, and the only action is copying the preview link.
 */
export function InviteModal({ me, previewLink, share, link, onCopyLink, onClose }: InviteModalProps) {
  useI18n();
  const soonId = useId();
  const [note, setNote] = useState<string>();
  const [email, setEmail] = useState('');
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
    const address = email.trim();
    if (!share || !address) return;
    void act(() => share.invite(address, role), t('plugins-studio.v5InviteSent', { email: address })).then(() => setEmail(''));
  };
  const members = on ? share.state.members ?? [] : [];
  return <StudioModal title={t('plugins-studio.v5InviteTitle')} name="invite-modal" onClose={onClose}>
    {owner ? <form className="oc-sv5m__row" data-studio="invite-email" onSubmit={submit}>
      <input className="oc-sv5m__field" type="email" required value={email} onChange={e => setEmail(e.target.value)} disabled={busy}
        placeholder={t('plugins-studio.v5InvitePlaceholder')} aria-label={t('plugins-studio.v5InvitePlaceholder')} />
      <select className="oc-sv5m__btn" data-studio="invite-role" value={role} aria-label={t('plugins-studio.v5RoleSelect')}
        onChange={e => setRole(e.target.value === 'view' ? 'view' : 'edit')} disabled={busy}>
        <option value="edit">{roleLabel('edit')}</option>
        <option value="view">{roleLabel('view')}</option>
      </select>
      <button type="submit" className="oc-sv5m__go" data-studio="invite-send" disabled={busy || !email.trim()}>{t('plugins-studio.v5Invite')}</button>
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
    {link ? <ShareLinkSection link={link} onCopyLink={onCopyLink} /> : null}
    {note ? <p className="oc-sv5m__note" role="status">{note}</p> : null}
  </StudioModal>;
}

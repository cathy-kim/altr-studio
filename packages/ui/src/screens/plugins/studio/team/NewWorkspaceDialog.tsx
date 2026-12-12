import { useState, type FormEvent } from 'react';
import type { StudioWorkspaceApi, WorkspaceRole, WorkspaceSummary } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { Alert } from '../../../../parts/Alert.tsx';
import { Button } from '../../../../parts/Button.tsx';
import { Dialog } from '../../../../parts/Dialog.tsx';
import type { HomeWork } from '../home/home-model.ts';
import { EmailChips, looksLikeEmail } from '../modals/EmailChips.tsx';
import { RolePicker } from './RolePicker.tsx';

interface NewWorkspaceDialogProps {
  readonly api: StudioWorkspaceApi;
  /** 이 기기의 내 작품: 팀으로 가져올 목록. 판매 중이 아닌 작품을 미리 고른다. */
  readonly works: readonly HomeWork[];
  readonly onClose: () => void;
  readonly onCreated: (workspace: WorkspaceSummary) => void;
}

/** 새 워크스페이스: 이름 → 로고(선택) → 멤버 초대(이메일 칩·역할) → 내 작품 가져오기. 만들면 초대 메일이 바로 간다. */
export function NewWorkspaceDialog({ api, works, onClose, onCreated }: NewWorkspaceDialogProps) {
  const [name, setName] = useState('');
  const [logo, setLogo] = useState('');
  const [emails, setEmails] = useState<string[]>([]);
  const [role, setRole] = useState<WorkspaceRole>('edit');
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(works.filter(work => work.status !== 'selling').map(work => work.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const badEmail = emails.some(email => !looksLikeEmail(email));
  const badLogo = logo.trim() !== '' && !/^https:\/\//.test(logo.trim());
  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || !name.trim() || badEmail || badLogo) return;
    setBusy(true);
    setError(undefined);
    try {
      const made = await api.create({
        name: name.trim(), ...(logo.trim() ? { logoUrl: logo.trim() } : {}),
        ...(emails.length ? { invites: { emails, role } } : {}), ...(picked.size ? { packIds: [...picked] } : {}),
      });
      onCreated(made.workspace);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  };
  const toggle = (id: string) => setPicked(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  return <Dialog open title={t('studio-team.newTitle')} onClose={onClose} actions={<>
    <Button onClick={onClose}>{t('studio-team.cancel')}</Button>
    <Button variant="accent" data-studio="ws-create" disabled={busy || !name.trim() || badEmail || badLogo} onClick={() => { void submit(); }}>
      {emails.length ? t('studio-team.createAndInvite') : t('studio-team.create')}
    </Button>
  </>}>
    <form className="oc-ws-form" data-studio="ws-new" onSubmit={event => { void submit(event); }}>
      <label className="oc-ws-field"><span>{t('studio-team.name')}</span>
        <input required maxLength={80} value={name} disabled={busy} onChange={event => setName(event.target.value)} placeholder={t('studio-team.namePlaceholder')} />
      </label>
      <label className="oc-ws-field"><span>{t('studio-team.logo')}</span>
        <input type="url" value={logo} disabled={busy} data-invalid={badLogo || undefined} onChange={event => setLogo(event.target.value)} placeholder="https://" />
        {badLogo ? <small role="alert">{t('studio-team.logoHttps')}</small> : null}
      </label>
      <div className="oc-ws-field"><span>{t('studio-team.inviteMembers')}</span>
        <EmailChips value={emails} onChange={setEmails} label={t('studio-team.emailPlaceholder')} disabled={busy} />
        <RolePicker value={role} onChange={setRole} disabled={busy} />
      </div>
      {works.length ? <fieldset className="oc-ws-field oc-ws-pick" data-studio="ws-pick-works">
        <legend>{t('studio-team.importWorks')}</legend>
        {works.map(work => <label key={work.id} className="oc-ws-check">
          <input type="checkbox" checked={picked.has(work.id)} disabled={busy} onChange={() => toggle(work.id)} />
          <span>{work.title}</span>
        </label>)}
        <small>{t('studio-team.importNote')}</small>
      </fieldset> : null}
      <p className="oc-ws-muted">{t('studio-team.inviteSendsNow')}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </form>
  </Dialog>;
}

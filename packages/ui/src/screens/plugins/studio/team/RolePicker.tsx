import type { WorkspaceRole } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';

export const ROLES: readonly WorkspaceRole[] = ['edit', 'view', 'admin'];
export const roleLabel = (role: WorkspaceRole): string => t('studio-team.role_' + role);

/** 초대 역할 고르기와 그 역할의 한 줄 설명(관리자·편집·보기만). */
export function RolePicker({ value, onChange, disabled = false }: { readonly value: WorkspaceRole; readonly onChange: (role: WorkspaceRole) => void; readonly disabled?: boolean }) {
  return <div className="oc-ws-role">
    <select value={value} disabled={disabled} aria-label={t('studio-team.roleSelect')} data-studio="ws-invite-role"
      onChange={event => onChange(event.target.value as WorkspaceRole)}>
      {ROLES.map(role => <option key={role} value={role}>{roleLabel(role)}</option>)}
    </select>
    <small>{t('studio-team.roleHint_' + value)}</small>
  </div>;
}

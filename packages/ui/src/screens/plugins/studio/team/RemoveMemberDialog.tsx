import type { WorkspaceMember } from '@opencharacter/core/studio';
import { useState } from 'react';
import { t } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { Alert } from '../../../../parts/Alert.tsx';
import { Button } from '../../../../parts/Button.tsx';
import { Dialog } from '../../../../parts/Dialog.tsx';

/** 내보내기 확인: 결과 세 줄 → 위험 버튼. 마지막 관리자면 버튼 대신 안내만 보인다. */
export function RemoveMemberDialog({ member, teamName, lastAdmin, onConfirm, onClose }: {
  readonly member: WorkspaceMember; readonly teamName: string; readonly lastAdmin: boolean;
  readonly onConfirm: () => Promise<void>; readonly onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async () => {
    setBusy(true);
    setError(undefined);
    try { await onConfirm(); } catch (failure) { setError(errorText(failure)); setBusy(false); }
  };
  return <Dialog open title={t('studio-team.removeTitle', { name: member.name })} onClose={onClose} actions={<>
    <Button onClick={onClose}>{lastAdmin ? t('studio-team.close') : t('studio-team.cancel')}</Button>
    {lastAdmin ? null : <Button variant="danger" data-studio="ws-remove-go" disabled={busy} onClick={() => { void run(); }}>{t('studio-team.removeGo')}</Button>}
  </>}>
    {lastAdmin ? <div data-studio="ws-last-admin"><Alert>{t('studio-team.lastAdmin')}</Alert></div> : <ul className="oc-ws-result" data-studio="ws-remove-result">
      <li>{t('studio-team.removeResult1', { team: teamName })}</li>
      <li>{t('studio-team.removeResult2')}</li>
      <li>{t('studio-team.removeResult3')}</li>
    </ul>}
    {error ? <Alert tone="danger">{error}</Alert> : null}
  </Dialog>;
}

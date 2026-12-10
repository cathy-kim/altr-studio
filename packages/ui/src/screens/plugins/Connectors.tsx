import { t } from '../../i18n/index.ts';
import { SERVICE_CONNECTORS, type PluginConnections, type ServiceConnectorPreview, type ServiceConnectorStatus } from '@opencharacter/core/studio';
import { useState } from 'react';
import { errorText } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { Dialog } from '../../parts/Dialog.tsx';
import { Icon } from '../../parts/Icon.tsx';

const ABOUT: Record<string, string> = { notion: 'plugins-market.connectorAboutNotion' };
const ACCESS = { read: 'plugins-market.connectorAccessRead', 'read-write': 'plugins-market.connectorAccessReadWrite' } as const;
const FAILURES: Record<string, string> = {
  sign_in_canceled: 'plugins-market.connectorSignInCanceled', sign_in_timeout: 'plugins-market.connectorSignInTimeout',
  state_mismatch: 'plugins-market.connectorStateMismatch', client_registration_required: 'plugins-market.connectorRegistrationRequired',
  keychain_required: 'plugins-market.connectorKeychainRequired',
};

/** 연결 실패·설정 필요 사유를 화면 문구로 바꾼다. 데스크톱은 오류 코드를 문구 대신 그대로 던진다. */
export function connectorFailure(code: string, name: string): string {
  const key = FAILURES[code];
  return key ? t(key, { name }) : t('plugins-market.connectorFailed', { reason: code });
}

interface ConnectorSectionProps { connections: PluginConnections; rows: ServiceConnectorStatus[]; onChange: () => Promise<void> }

/** 플러그인 화면의 커넥터 구획. 카드에서 연결(동의 → 브라우저 로그인)과 연결 끊기(확인)를 한다. */
export function ConnectorSection({ connections, rows, onChange }: ConnectorSectionProps) {
  const [consent, setConsent] = useState<ServiceConnectorPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [leaving, setLeaving] = useState<ServiceConnectorStatus | null>(null);
  const nameOf = (id: string) => SERVICE_CONNECTORS.find(c => c.id === id)?.name ?? id;
  async function open(id: string) {
    setError(''); setNotice('');
    try { setConsent(await connections.previewConnector(id)); } catch (e) { setNotice(connectorFailure(errorText(e), nameOf(id))); }
  }
  async function connect(preview: ServiceConnectorPreview) {
    setBusy(true); setError('');
    try {
      const result = await connections.connectConnector(preview.id);
      if (!result.connected) { setError(connectorFailure(result.needsSetup ?? 'unknown', preview.name)); return; }
      setConsent(null); setNotice(t('plugins-market.connectorConnectedNotice', { name: preview.name }));
      await onChange();
    } catch (e) { setError(connectorFailure(errorText(e), preview.name)); }
    finally { setBusy(false); }
  }
  async function disconnect(row: ServiceConnectorStatus) {
    setBusy(true);
    try { await connections.disconnect(row.id); setLeaving(null); setNotice(''); await onChange(); }
    catch (e) { setNotice(connectorFailure(errorText(e), nameOf(row.id))); setLeaving(null); }
    finally { setBusy(false); }
  }
  return <section aria-labelledby="connectors-title" className="mb-6">
    <header className="mb-3 flex flex-wrap items-baseline gap-2">
      <h2 id="connectors-title" className="text-base font-semibold">{t('plugins-market.connectors')}</h2>
      <p className="text-xs text-text-2">{t('plugins-market.connectorsHint')}</p>
    </header>
    {notice && <p role="status" className="mb-3 flex items-center gap-1.5 text-sm"><Icon name="check" />{notice}</p>}
    <ul aria-label={t('plugins-market.connectors')} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {rows.map(row => {
        const c = SERVICE_CONNECTORS.find(item => item.id === row.id);
        const name = c?.name ?? row.id;
        return <li key={row.id} aria-label={name} className="flex flex-col rounded-lg border border-line bg-surface p-4">
          <div className="flex items-start gap-3">
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-2 text-base font-semibold">{name.slice(0, 1)}</span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold">{name}</h3>
              <p className="truncate text-xs text-text-2">{ABOUT[row.id] ? t(ABOUT[row.id]!) : c?.accountLabel}</p>
            </div>
            {row.connected ? <span className="flex shrink-0 items-center gap-1 text-xs text-accent-text"><Icon name="check" size={14} />{t('plugins-market.connectorConnected')}</span>
              : row.needsSetup ? <span className="shrink-0 text-xs text-text-2">{t('plugins-market.connectorNeedsSetup')}</span>
                : <Button className="shrink-0" onClick={() => void open(row.id)}>{t('plugins-market.connectorConnect')}</Button>}
          </div>
          {row.needsSetup && <p className="mt-2 text-xs text-text-2">{connectorFailure(row.needsSetup, name)}</p>}
          <div className="mt-3 flex items-center gap-2 border-t border-line pt-3 text-xs text-text-2">
            <span className="mr-auto">{c && t(ACCESS[c.access])}{c && ' · ' + t('plugins-market.connectorAccountNeeded', { name })}</span>
            {row.connected && <Button variant="ghost" onClick={() => setLeaving(row)}>{t('plugins-market.connectorDisconnect')}</Button>}
          </div>
        </li>;
      })}
    </ul>
    {consent && <Dialog open title={t('plugins-market.connectorConsentTitle')} description={consent.name} onClose={() => { if (!busy) setConsent(null); }}
      actions={<><Button disabled={busy} onClick={() => setConsent(null)}>{t('plugins-market.connectorCancel')}</Button>
        <Button variant="accent" disabled={busy} onClick={() => void connect(consent)}>{t('plugins-market.connectorConnectWith', { name: consent.name })}</Button></>}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 break-words text-sm">
        <dt className="text-text-2">{t('plugins-market.connectorHosts')}</dt><dd>{consent.net.join(', ')}</dd>
        <dt className="text-text-2">{t('plugins-market.connectorAccount')}</dt><dd>{consent.accountLabel}</dd>
        <dt className="text-text-2">{t('plugins-market.connectorAccess')}</dt><dd>{t(ACCESS[consent.access])}</dd>
      </dl>
      {busy && <p role="status" className="rounded-md bg-surface-2 p-3 text-sm">{t('plugins-market.connectorSigningIn', { name: consent.name })}</p>}
      {error && <p role="alert" className="text-sm">{error}</p>}
    </Dialog>}
    {leaving && <Dialog open title={t('plugins-market.connectorDisconnectTitle', { name: nameOf(leaving.id) })}
      description={t('plugins-market.connectorDisconnectBody', { name: nameOf(leaving.id) })} onClose={() => { if (!busy) setLeaving(null); }}
      actions={<><Button disabled={busy} onClick={() => setLeaving(null)}>{t('plugins-market.connectorCancel')}</Button>
        <Button variant="primary" disabled={busy} onClick={() => void disconnect(leaving)}>{t('plugins-market.connectorDisconnect')}</Button></>} />}
  </section>;
}

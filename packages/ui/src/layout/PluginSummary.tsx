import { formatNumber, t } from '../i18n/index.ts';
import { useEffect, useState } from 'react';
import { useStudio, useHostEvents } from '../studio-context.ts';
import type { ConnectionStatus } from '@opencharacter/core/studio';
import { connectedProviderLabel } from '../labels.ts';

export function PluginSummary({ view }: { view?: string }) {
  const { engine, pluginApi } = useStudio();
  const [revision, setRevision] = useState(0);
  const [connected, setConnected] = useState<ConnectionStatus[] | null>();
  const [balance, setBalance] = useState<number | null>();
  const device = connected === undefined ? t('screenShell.checkingDevice') : connected === null ? t('screenShell.checkConnection')
    : t(pluginApi?.host === 'desktop' ? 'screenShell.desktop' : 'screenShell.web');
  const providers = connected === undefined ? t('screenShell.checking') : connected === null ? t('screenShell.unavailable')
    : connected.map(connectedProviderLabel).join(' · ') || t('screenShell.noConnection');
  const credits = !pluginApi?.wallet ? t('screenShell.disconnected') : balance === undefined ? t('screenShell.checking')
    : balance === null ? t('screenShell.unavailable') : formatNumber(balance);
  useHostEvents(event => { if (event.type === 'login') setRevision(n => n + 1); });
  useEffect(() => {
    const refresh = () => setRevision(n => n + 1);
    window.addEventListener('focus', refresh);
    const off = pluginApi?.onEvent(event => { if (event.type === 'done') refresh(); });
    return () => { off?.(); window.removeEventListener('focus', refresh); };
  }, [pluginApi]);
  useEffect(() => {
    let live = true;
    void engine.connections().then(rows => {
      if (live) setConnected(rows.filter(row => row.connected));
    }).catch(() => { if (live) setConnected(null); });
    if (pluginApi?.wallet) {
      void pluginApi.wallet().then(wallet => { if (live) setBalance(wallet.balance); })
        .catch(() => { if (live) setBalance(null); });
    }
    return () => { live = false; };
  }, [engine, pluginApi, view, revision]);
  return <section aria-label={t('screenShell.deviceUsage')} className="rounded-lg bg-surface-2 px-3 py-2 text-xs leading-5 text-text-2">
    <p className="text-text">{t('screenShell.device', { device })}</p><p>{t('screenShell.subscriptions', { providers })}</p><p>{t('screenShell.creditBalance', { credits })}</p>
  </section>;
}

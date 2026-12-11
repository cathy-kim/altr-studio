import { useI18n, t } from '../../i18n/index.ts';
import { MarkdownText } from '../../parts/MarkdownText.tsx';
import type { InstallPreview, InstallSource, PackSummary, ProviderId } from '@opencharacter/core/studio';
import { useEffect, useRef, useState } from 'react';
import { useStudio, usePluginApi } from '../../studio-context.ts';
import { errorText, permissionText, pluginPriceText, TRUST_LABELS } from '../../labels.ts';
import { MARKET_CURRENCY } from '../../i18n/index.ts';
import { Button } from '../../parts/Button.tsx';
import { Sheet } from '../../parts/Sheet.tsx';

interface ConsentSheetProps {
  source: InstallSource;
  external?: boolean;
  inspected?: InstallPreview;
  onClose: () => void;
  onInstalled: () => void;
}

export function ConsentSheet({ source, onClose, onInstalled, external, inspected }: ConsentSheetProps) {
  useI18n();
  const api = usePluginApi();
  const { engine, market = 'KR' } = useStudio();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [detail, setDetail] = useState<InstallPreview | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [packs, setPacks] = useState<PackSummary[]>([]);
  const [packId, setPackId] = useState('');
  const [provider, setProvider] = useState<ProviderId>();
  const [write, setWrite] = useState<string[]>([]);
  const [useRemoteAccount, setUseRemoteAccount] = useState(false);
  const [net, setNet] = useState<string[]>([]);
  const [publicationCheck, setPublicationCheck] = useState(false);
  const active = useRef(false);
  useEffect(() => {
    let live = true;
    void engine.listPacks().then(rows => { if (live) setPacks(rows); }).catch(error => { if (live) setNotice(errorText(error)); });
    return () => { live = false; };
  }, [engine]);
  useEffect(() => {
    active.current = true;
    let live = true;
    const inspection = inspected && attempt === 0 ? Promise.resolve(inspected) : api.inspect(source);
    void inspection.then(preview => {
      if (!live) return;
      setDetail(preview); setPackId(''); setPublicationCheck(false);
      setUseRemoteAccount(false);
      setProvider(preview.permissions.adult ? 'grok' : preview.permissions.accounts[0]);
      setWrite(preview.kind === 'local-mcp' ? preview.permissions.fs.write : []);
      setNet(preview.kind === 'local-mcp' || preview.kind === 'remote-mcp' ? preview.permissions.net : []);
    })
      .catch((error: unknown) => { if (live) setNotice(errorText(error)); });
    return () => { live = false; active.current = false; };
  }, [api, source, attempt, inspected]);

  const title = external ? t('plugins-market.confirmAddition') : t('plugins-market.confirmInstallation');
  if (!detail) return <Sheet open placement="center" title={title} onClose={onClose}>
    <p role="status">{notice ?? t('plugins-market.checkingPluginDetails')}</p>
    {notice && <Button onClick={() => { setNotice(null); setAttempt(value => value + 1); }}>{t('plugins-market.checkAgain')}</Button>}
  </Sheet>;
  const local = detail.kind === 'local-mcp';
  const humanize = detail.trust === 'builtin' && detail.pluginId === 'humanize' && detail.permissions.fs.read.includes('pack:**');
  const lockedNet = local || detail.kind === 'remote-mcp';
  const granted = { ...detail.permissions, fs: { read: detail.permissions.fs.read, write }, net,
    accounts: !local && provider && detail.permissions.accounts.length ? [provider] : detail.permissions.accounts };
  const permissions = permissionText({ ...granted, fs: { read: humanize ? [] : granted.fs.read, write: local ? write : [] }, net: lockedNet ? net : [] });
  const providers: ProviderId[] = detail.permissions.adult ? ['grok'] : detail.permissions.accounts.length ?
    detail.permissions.accounts : ['chatgpt', 'claude', 'gemini', 'grok', 'openai-compatible'];
  const names: Record<ProviderId, string> = { chatgpt: t('plugins-market.codexChatgptSubscription'), claude: 'Claude', grok: 'Grok', gemini: 'Gemini', 'openai-compatible': t('plugins-market.customApi') };
  const dangerSeverity = detail.danger.some((item) => item.severity === 'high') || detail.kind === 'local-mcp'
    ? t('plugins-market.high')
    : detail.danger.some((item) => item.severity === 'medium') ? t('plugins-market.medium') : t('plugins-market.low');
  const localExecutionWarning = detail.kind === 'local-mcp'
    ? t('plugins-market.localMcpCanStartPluginProcessesVerifyThe')
    : null;

  const install = async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      if (provider || packId || publicationCheck || useRemoteAccount) await api.install(source, granted, detail.target,
        { ...(provider && { provider }), ...(packId && { packId }), ...(publicationCheck && { publicationCheck }), ...(useRemoteAccount && { useRemoteAccount }) });
      else await api.install(source, granted, detail.target);
      if (active.current) onInstalled();
    } catch (error) {
      if (!active.current) return;
      if (errorText(error).endsWith('INSTALL_TARGET_CHANGED')) {
        setDetail(null);
        setNotice(t('plugins-market.theInstallationTargetChangedCheckTheNewVersion'));
        setAttempt(value => value + 1);
      } else setNotice(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open placement="center" title={title} onClose={onClose}>
      <div className="grid gap-5">
        <div>
          <p className="text-sm font-semibold text-text">{detail.title} · {detail.version}</p>
          {detail.description && <MarkdownText className="mt-1 text-sm text-text-2" text={detail.description}/>}
          {external && <p className="break-all text-sm text-text-2">{Object.values(source)[0]}</p>}
          {detail.target.remoteMcp && <p className="break-all text-sm text-text-2">
            {detail.target.remoteMcp.url} · {detail.target.remoteMcp.accountId && (detail.trust !== 'builtin' || useRemoteAccount) ? t('plugins-market.useConnectedAccount') : t('plugins-market.useWithoutAccount')}
            {' · '}{detail.target.remoteMcp.tools.map(tool => tool.name).join(', ')}
          </p>}
          {detail.trust === 'builtin' && detail.target.remoteMcp?.accountId && <label className="mt-1 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={useRemoteAccount} onChange={e => setUseRemoteAccount(e.target.checked)}/>{t('plugins-market.useTheConnectedAccountWithThisPluginOptional')}</label>}
          <p className="mt-1 text-sm text-text-2">{t('plugins-market.reviewTheAccessThisPluginRequestsBeforeInstalling')}</p>
          {detail.skillFiles && <details className="mt-2 text-sm" open={attempt > 0}>
            <summary>{t('plugins-market.other', { length: detail.skillFiles.length })}</summary>
            <ul className="max-h-32 overflow-auto">{detail.skillFiles.map(file =>
              <li key={file.path} className="break-all">{file.path} · {file.script ? t('plugins-market.scriptExecutionExcluded') : t('plugins-market.excludedFromInstallation')} {file.warnings.join(' · ')}</li>)}</ul>
          </details>}
        </div>
        <section>
          <h3 className="text-sm font-semibold text-text">{t('plugins-market.permissions')}</h3>
          <ul className="mt-2 grid gap-1 text-sm text-text-2">
            {permissions.map((permission) => <li key={permission}>{permission}</li>)}
          </ul>
          {humanize && <label className="mt-1 flex items-center gap-2 text-sm">
            <input type="checkbox" disabled checked/>{t('plugins-market.readPackTextRequired')}</label>}
          {!local && detail.permissions.fs.write.map(value => <label key={value} className="mt-1 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={write.includes(value)} onChange={e => setWrite(e.target.checked ? [...write,value] : write.filter(v => v !== value))}/>
            {humanize ? t('plugins-market.saveEditsAsSuggestionsTurnOffToOnly') : t('plugins-market.writeFiles') + value + t('plugins-market.optional')}</label>)}
          {humanize && <label className="mt-1 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={publicationCheck} onChange={e => setPublicationCheck(e.target.checked)}/>{t('plugins-market.includeInPrepublicationChecksAutomatically')}</label>}
          {!lockedNet && detail.permissions.net.map(value => <label key={value} className="mt-1 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={net.includes(value)} onChange={e => setNet(e.target.checked ? [...net,value] : net.filter(v => v !== value))}/>{t('plugins-market.networkOptional', { value })}</label>)}
        </section>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1">{t('plugins-market.executionModel')}<select value={provider ?? ''} onChange={e => setProvider(providers.find(p => p === e.target.value))}
            className="min-w-0 rounded-md border border-line bg-bg p-2">{!detail.permissions.accounts.length && !detail.permissions.adult && <option value="">{t('plugins-market.chooseWhenRunning')}</option>}
            {providers.map(p => <option key={p} value={p}>{names[p]}</option>)}</select></label>
          <label className="flex min-w-0 flex-col gap-1">{t('plugins-market.enableFor')}<select value={packId} onChange={e => setPackId(e.target.value)} className="min-w-0 rounded-md border border-line bg-bg p-2">
            <option value="">{t('plugins-market.allPacks')}</option>{packs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        </div>
        <dl className="grid gap-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-text-2">{t('plugins-market.estimatedCost')}</dt><dd className="font-medium text-text">{pluginPriceText(detail.price, MARKET_CURRENCY[market])}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-text-2">{t('plugins-market.trustLevel')}</dt><dd className="font-medium text-text">{TRUST_LABELS[detail.trust]}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-text-2">{t('plugins-market.riskLevel')}</dt><dd className="font-medium text-text">{dangerSeverity}</dd></div>
        </dl>
        {localExecutionWarning !== null ? <p className="text-sm font-medium text-text">{localExecutionWarning}</p> : null}
        {detail.danger.length > 0 ? <p className="text-sm font-medium text-text">{t('plugins-market.riskWarning')}{detail.danger.map((item) => item.message).join(', ')}</p> : null}
        {notice !== null ? <p className="text-sm text-text-2">{notice}</p> : null}
        <div className="flex justify-end gap-2"><Button disabled={busy} onClick={onClose}>{t('plugins-market.cancel')}</Button>
          <Button variant="accent" className="font-bold" disabled={busy} onClick={() => { void install(); }}>{external ? t('plugins-market.agreeAndAdd') : t('plugins-market.agreeAndInstall')}</Button></div>
      </div>
    </Sheet>
  );
}

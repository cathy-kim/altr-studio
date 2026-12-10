import { formatMoney, MARKET_CURRENCY, useI18n, t } from '../../i18n/index.ts';
import type { DeviceReport, InstallSource, InstalledPlugin, PluginPermissions } from '@opencharacter/core/studio';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { StudioFrame } from './studio/section/studio-route.ts';

import { useStudio, usePluginApi } from '../../studio-context.ts';
import { costText, COST_LABELS, errorText, permissionText, PLUGIN_KIND_LABELS, TRUST_LABELS } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { Sheet } from '../../parts/Sheet.tsx';
import { ConsentSheet } from './ConsentSheet.tsx';
import { useStudioNavigate } from './studio/section/studio-route.ts';

export function Manage() {
  const inStudio = useContext(StudioFrame);
  const go = useStudioNavigate();
  const { locale } = useI18n();
  const api = usePluginApi();
  const { market = 'KR', store } = useStudio();
  const [plugins, setPlugins] = useState<InstalledPlugin[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<InstalledPlugin | null>(null);
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  });
  const [devices, setDevices] = useState<DeviceReport[]>([]);
  const [device, setDevice] = useState('all');
  const [pairing, setPairing] = useState(false);
  const [localCard, setLocalCard] = useState('');
  const [address, setAddress] = useState('');
  const [recipient, setRecipient] = useState('');
  const [otherCard, setOtherCard] = useState('');
  const [versions, setVersions] = useState<Record<string, { version: string; newer: boolean } | null>>({});
  const [upgrade, setUpgrade] = useState<InstallSource | null>(null);
  const generation = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    const seq = ++generation.current;
    const list = await api.list();
    if (seq !== generation.current) return;
    setPlugins(list);
    const reports = await api.management?.devices(month);
    if (seq !== generation.current) return;
    if (reports) setDevices(reports);
    const versions = await Promise.all(list.map(async p => {
      try {
        if (p.trust === 'local-unsigned') return [p.id, null] as const;
        const detail = await api.detail(p.id);
        return [p.id, { version: detail.version, newer: detail.updateAvailable === true }] as const;
      } catch { return [p.id, null] as const; }
    }));
    if (generation.current === seq) setVersions(Object.fromEntries(versions));
  }, [api, month]);

  useEffect(() => {
    let live = true;
    void load().catch((error: unknown) => { if (live) setNotice(errorText(error)); });
    return () => { live = false; generation.current++; };
  }, [load]);

  const update = async (action: () => Promise<void>, success?: string): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      await load();
      if (success) setNotice(success);
    } catch (error) {
      setNotice(errorText(error));
    } finally { setBusy(false); }
  };

  const local = devices[0];
  const visible = device === 'all' ? devices : devices.filter(d => d.id === device);
  const showLocal = !local || device === 'all' || local.id === device;
  const stats = visible.filter(d => d.month === month);
  const peers = devices.slice(1);
  const total = (field: 'texts' | 'images' | 'credits' | 'songs') =>
    stats.reduce((sum, report) => sum + (report.usage?.[field] ?? 0), 0).toLocaleString(locale, { maximumFractionDigits: 3 });
  return (
    <div className="w-full px-4 py-6 md:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-semibold text-text">{t('plugins-market.installedPlugins', { length: plugins?.length ?? '' })}</h1>
        <Button onClick={() => go({ name: 'plugins', view: 'market' })}>{inStudio ? t('plugins-studio.v5SkillsMarket') : t('plugins-market.marketplace')}</Button>
        {api.management && <Button onClick={() => go({ name: 'plugins', view: 'desktop' })}>{t('plugins-market.manageThisComputer')}</Button>}
        <Button disabled={busy} onClick={() => void update(async () => {})}>{t('plugins-market.checkForUpdates')}</Button>
        <Button variant="primary" onClick={() => go({ name: 'plugins', view: 'add' })}>{t('plugins-market.addPlugin')}</Button>
      </div>
      {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
      {!plugins && !notice && <p role="status" className="mt-3">{t('plugins-market.loadingInstalledPlugins')}</p>}
      {!plugins && notice && <Button onClick={() => { setNotice(null); void load().catch((error: unknown) => setNotice(errorText(error))); }}>{t('plugins-market.retry')}</Button>}
      {api.management && <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">{t('plugins-market.device')}<select className="border border-line bg-surface p-2" value={device} onChange={e => setDevice(e.target.value)}>
          <option value="all">{t('plugins-market.allDevices')}</option>{devices.map((d,i) => <option key={d.id} value={d.id}>{i ? d.label : t('plugins-market.thisDesktop')}</option>)}</select></label>
        <label className="grid gap-1 text-sm">{t('plugins-market.usagePeriod')}<input type="month" className="border border-line bg-surface p-2" value={month}
          onChange={e => { if (e.target.value) setMonth(e.target.value); }} /></label>
        <Button onClick={() => { setPairing(true); setLocalCard(''); setOtherCard(''); setRecipient('');
          void api.management!.pairingAddress().then(setAddress).catch(e => setNotice(errorText(e))); }}>{t('plugins-market.pairDevices')}</Button></div>}
      {visible.length > 0 && <dl className="my-5 grid grid-cols-2 gap-2 md:grid-cols-4">{[
        [t('plugins-market.subscriptionUsageThisMonth'), formatMoney(0, MARKET_CURRENCY[market]), t('plugins-market.text') + total('texts') + t('plugins-market.runsImages') + total('images') + t('plugins-market.imagesManage')],
        [t('plugins-market.creditUsage'), total('credits') + t('plugins-market.credits')],
        [t('plugins-market.externalAccount'), 'Suno ' + total('songs') + t('plugins-market.tracks')],
        [t('plugins-market.pcHelper'), t('plugins-market.connected'), t('plugins-market.pairedDevices') + peers.length + t('plugins-market.devices')],
      ].map(([label, value, detail]) => <div key={label} className="rounded-md bg-surface p-3">
        <dt className="text-xs text-text-2">{label}</dt><dd className="mt-1 text-xl font-bold">{value}</dd>
        {detail && <dd className="text-xs text-text-2">{detail}</dd>}
      </div>)}</dl>}
      {visible.length > 0 && <p className="mb-3 text-xs text-text-2">{t('plugins-market.runsThisMonth')}{stats.reduce((sum,d) => sum + d.runs,0)}{t('plugins-market.cost')}{formatMoney(stats.reduce((sum,d) => sum + d.milliwon,0) / 1000)}{visible.some(d => d.month !== month || !d.usage) && t('plugins-market.totalsIncludeOnlyDevicesWithDetailedUsageData')}</p>}
      {showLocal && plugins && plugins.length > 0 && <div className="overflow-x-auto"><table aria-label={t('plugins-market.installedPluginsManage')} className="w-full text-left text-sm">
        <thead className="bg-surface"><tr>{[t('plugins-market.command'), t('plugins-market.configuration'), t('plugins-market.usageAndCost'), t('plugins-market.byDevice'), t('plugins-market.permissions'), t('plugins-market.version'), t('plugins-market.status'), t('plugins-market.manage')].map(col =>
          <th key={col} className="p-2">{col}</th>)}</tr></thead>
        <tbody>{plugins.map(plugin => <tr key={plugin.id} className="border-b border-line align-top">
          <th scope="row" className="p-2">{plugin.command || plugin.id}</th>
          <td className="p-2">{PLUGIN_KIND_LABELS[plugin.kind]}<p className="text-xs text-text-2">{TRUST_LABELS[plugin.trust]}</p></td>
          <td className="p-2">{COST_LABELS[plugin.granted.cost]} · {local?.plugins.find(p => p.id === plugin.id)?.runs ?? 0}{t('plugins-market.times')}</td>
          <td className="p-2">{(['desktop', 'web', 'mobile'] as const).map((platform, i) => {
            const direct = plugin.runsOn?.includes(platform);
            const helper = platform !== 'desktop' && plugin.runsOn?.includes('desktop');
            const status = !plugin.enabled ? t('plugins-market.off') : !plugin.runsOn ? t('plugins-market.pendingVerification') : direct ? '✓' : helper ? t('plugins-market.helper') : '—';
            return <p key={platform}>{[t('plugins-market.desktop'),t('plugins-market.web'),t('plugins-market.mobileManage')][i]} {status}</p>;
          })}{peers.filter(d => d.plugins.some(p => p.id === plugin.id)).map(d => <p className="text-xs text-text-2" key={d.id}>{t('plugins-market.installed', { label: d.label })}</p>)}</td>
          <td className="p-2"><details><summary>{t('plugins-market.viewPermissions')}</summary>{permissionText(plugin.granted).map(value => <p key={value}>{value}</p>)}</details>
            <Button disabled={busy} variant="ghost" onClick={() => void update(() => api.revoke(plugin.id, plugin.granted satisfies Partial<PluginPermissions>), plugin.id + t('plugins-market.permissionsRevoked'))}>{t('plugins-market.revokePermissions')}</Button></td>
          <td className="p-2">v{plugin.version}
            {versions[plugin.id]?.newer ?
              <Button onClick={() => setUpgrade({ market: plugin.id })}>{t('plugins-market.updateToV', { version: versions[plugin.id]?.version ?? '' })}</Button> :
              <p className="text-xs text-text-2">{versions[plugin.id] ? t('plugins-market.upToDate') : plugin.trust === 'local-unsigned' ? t('plugins-market.directInstall') : t('plugins-market.awaitingVersionCheck')}</p>}</td><td className="p-2">{plugin.enabled ? t('plugins-market.on') : t('plugins-market.off')}</td>
          <td className="p-2"><div className="flex gap-1"><Button disabled={busy} onClick={() => void update(() => api.setEnabled(plugin.id, !plugin.enabled))}>{plugin.enabled ? t('plugins-market.turnOff') : t('plugins-market.turnOn')}</Button>
            <Button disabled={busy} onClick={() => setRemoving(plugin)}>{t('plugins-market.delete')}</Button></div></td>
        </tr>)}</tbody>
      </table></div>}
      {showLocal && plugins !== null && plugins.length === 0 ? <p className="mt-6 text-sm text-text-2">{t('plugins-market.noPluginsInstalled')}</p> : null}
      {visible.filter(d => d.id !== local?.id).map(d => <section key={d.id} className="my-5 rounded-md border border-line p-4">
        <h2 className="font-semibold">{d.label} · {d.platform}</h2><p className="text-xs text-text-2">{t('plugins-market.devicesReceivedOn', { value: new Date(d.at).toLocaleString(locale) })}</p>
        {d.month !== month && <p>{t('plugins-market.noDeviceUsageCardForTheSelectedMonth')}</p>}
        <ul>{d.plugins.map(p => <li className="flex flex-wrap gap-3 border-b border-line py-2" key={p.id}>
          <strong>{p.id}</strong><span>v{p.version}</span><span>{p.enabled ? t('plugins-market.on') : t('plugins-market.off')}</span>
          {d.month === month && <span>{t('plugins-market.runs', { runs: p.runs, value: costText({ krw: p.milliwon / 1000, credits: p.credits }) })}</span>}</li>)}</ul>
        <Button onClick={() => void update(async () => { await api.management!.forget(d.id); setDevice('all'); })}>{t('plugins-market.unpair')}</Button></section>)}
      {api.management && pairing && <Sheet open title={t('plugins-market.pairDevices')} onClose={() => setPairing(false)}>
        <p className="text-sm">{t('plugins-market.exchangePairingAddressesWithTheOtherDeviceEach')}</p>
        <label className="mt-2 grid text-sm">{t('plugins-market.thisDeviceSAddress')}<input readOnly value={address} onFocus={e => e.target.select()} className="bg-surface p-2" /></label>
        <label className="my-2 grid text-sm">{t('plugins-market.otherDeviceSAddress')}<input value={recipient} onChange={e => { setRecipient(e.target.value); setLocalCard(''); }} className="border border-line bg-surface p-2" /></label>
        <Button disabled={!recipient.trim()} onClick={() => void api.management!.deviceCard(month, recipient.trim()).then(setLocalCard).catch(e => setNotice(errorText(e)))}>{t('plugins-market.createDeviceCard')}</Button>
        {localCard && <label className="mt-2 grid text-sm">{t('plugins-market.thisDeviceSCard')}<textarea readOnly value={localCard} onFocus={e => e.target.select()} className="bg-surface p-2" /></label>}
        <label className="my-3 grid text-sm">{t('plugins-market.otherDeviceSCard')}<textarea className="border border-line bg-surface p-2" value={otherCard} onChange={e => setOtherCard(e.target.value)} /></label>
        <Button disabled={!otherCard.trim() || !recipient.trim() || busy} onClick={() => void update(async () => {
          await api.management!.pair(otherCard.trim(), recipient.trim()); setPairing(false);
        }, t('plugins-market.deviceCardAdded'))}>{t('plugins-market.pair')}</Button>{notice && <p role="status">{notice}</p>}</Sheet>}
      {upgrade && <ConsentSheet source={upgrade} onClose={() => setUpgrade(null)} onInstalled={() => {
        setUpgrade(null); void update(async () => {}, t('plugins-market.updatedToTheNewVersion'));
      }} />}
      {removing && <Sheet open title={t('plugins-market.deletePlugin')} onClose={() => setRemoving(null)}>
        <p className="mb-4">{removing.command || removing.id}{t('plugins-market.fromThisDesktop')}</p>
        <div className="flex gap-2"><Button onClick={() => setRemoving(null)}>{t('plugins-market.cancel')}</Button>
          <Button variant="primary" disabled={busy} onClick={() => {
            const id = removing.id;
            setRemoving(null);
            void update(() => api.remove(id), id + t('plugins-market.removed'));
          }}>{t('plugins-market.confirmDeletion')}</Button></div>
      </Sheet>}
    </div>
  );
}

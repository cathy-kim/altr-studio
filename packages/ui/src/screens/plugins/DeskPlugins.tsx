import { useI18n, t } from '../../i18n/index.ts';
import type { DesktopStatus, InstalledPlugin } from '@opencharacter/core/studio';
import { useCallback, useEffect, useState } from 'react';
import { useStudio, usePluginApi } from '../../studio-context.ts';
import { COST_LABELS, errorText, PLUGIN_KIND_LABELS } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { useStudioNavigate } from './studio/section/studio-route.ts';

export function DeskPlugins() {
  const go = useStudioNavigate();
  const { locale } = useI18n();
  const api = usePluginApi(), management = api.management;
  const { store } = useStudio();
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!management) return;
    const [next, list] = await Promise.all([management.desktop(), api.list()]);
    setStatus(next); setInstalled(list);
  }, [api, management]);
  useEffect(() => {
    const refresh = () => void load().catch((e: unknown) => setError(errorText(e)));
    refresh(); const timer = window.setInterval(refresh, 2500);
    return () => window.clearInterval(timer);
  }, [load]);
  async function action(fn: () => Promise<unknown>) {
    try { setError(''); await fn(); await load(); } catch (e) { setError(errorText(e)); }
  }
  const add = () => go({ name: 'plugins', view: 'add' });
  const showLogs = status?.logs.filter(log => !selected || log.pluginId === selected) ?? [];
  return <div className="w-full space-y-5 px-4 py-6 md:px-6">
    <header className="flex flex-wrap items-center gap-2"><h1 className="mr-auto text-2xl font-semibold">{t('plugins-market.pluginsAndSkills')}</h1>
      <Button onClick={add}>{t('plugins-market.addMcpServerUrlOrCommand')}</Button><Button onClick={add}>{t('plugins-market.addSkillFolder')}</Button></header>
    {error && <p role="alert">{error}</p>}
    {!management ? <p>{t('plugins-market.connectTheDesktopHelperOnThisComputer')}</p> : <>
      <div className="overflow-x-auto"><table aria-label={t('plugins-market.desktopPluginProcesses')} className="w-full text-left text-sm">
        <thead className="bg-surface"><tr>{[t('plugins-market.plugin'), t('plugins-market.type'), t('plugins-market.accountAndExecution'), t('plugins-market.status'), t('plugins-market.port'), t('plugins-market.manage')].map(c => <th key={c} className="p-3">{c}</th>)}</tr></thead>
        <tbody>{installed.map(p => {
          const processes = status?.processes.filter(item => item.pluginId === p.id) ?? [];
          const runId = processes.find(item => item.runId)?.runId;
          const ports = processes.flatMap(process => process.ports);
          return <tr key={p.id} className="border-b border-line"><th className="p-3">{p.command ?? p.id}</th><td className="p-3">{PLUGIN_KIND_LABELS[p.kind]}</td>
            <td className="p-3">{p.granted.accounts.join(' · ') || COST_LABELS[p.granted.cost]}</td>
            <td className="p-3">{processes.length ? t('plugins-market.running') : p.enabled ? t('plugins-market.waiting') : t('plugins-market.off')}</td>
            <td className="p-3">{ports.map(port => 'localhost:' + port).join(', ') || '—'}</td>
            <td className="p-3"><Button onClick={() => void action(() => runId ? api.cancel(runId) : api.setEnabled(p.id, !p.enabled))}>
              {runId ? t('plugins-market.stop') : p.enabled ? t('plugins-market.turnOff') : t('plugins-market.turnOn')}</Button> <Button onClick={() => setSelected(p.id)}>{t('plugins-market.logs')}</Button></td></tr>;
        })}</tbody></table></div>
      {status && !installed.length && <p className="text-text-2">{t('plugins-market.noPluginsInstalled')}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-md border border-line p-4"><header className="flex items-center gap-2"><h2 className="mr-auto font-semibold">{t('plugins-market.watchedSkillFolders')}</h2>
          <Button onClick={() => void action(() => management.watchFolder())}>{t('plugins-market.chooseFolder')}</Button></header>
          {status?.folders.length ? <ul>{status.folders.map(f => <li key={f.path} className="mt-3 break-all text-sm">{t('plugins-market.otherDeskPlugins', { path: f.path, length: f.skills.length })}<Button onClick={() => void action(() => management.unwatch(f.path))}>{t('plugins-market.stopWatching')}</Button>
            <p className="text-text-2">{f.issue || f.skills.join(' · ')}{t('plugins-market.reloaded', { value: new Date(f.updatedAt).toLocaleTimeString(locale) })}</p></li>)}</ul> :
            <p className="mt-3 text-sm text-text-2">{t('plugins-market.noFoldersBeingWatched')}</p>}</section>
        <section className="rounded-md border border-line p-4"><h2 className="font-semibold">{t('plugins-market.logsDeskPlugins')}{selected || t('plugins-market.all')}</h2>
          {showLogs.length ? <ol>{showLogs.map((log, i) => <li key={i} className="mt-2 text-sm">{new Date(log.at).toLocaleTimeString(locale)} · {log.pluginId} · {log.text}</li>)}</ol>
            : <p className="mt-3 text-sm text-text-2">{t('plugins-market.noProcessHistoryForThisSession')}</p>}</section>
      </div></>}
  </div>;
}

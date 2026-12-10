import { useI18n, t } from '../../i18n/index.ts';
import type { InstallPreview, InstallSource, PluginConnections } from '@opencharacter/core/studio';
import { useEffect, useState } from 'react';
import { usePluginApi } from '../../studio-context.ts';
import { errorText } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { ConsentSheet } from './ConsentSheet.tsx';

const panel = 'flex min-w-0 flex-col gap-3 rounded-lg bg-surface p-4';
const field = 'h-10 w-full rounded-md bg-surface-2 px-3 text-sm text-text focus-visible:outline-accent';
const caption = 'grid gap-1 text-sm text-text';
const badge = 'rounded-sm bg-surface-2 px-2 py-1 text-xs font-normal text-text-2';
type Providers = Awaited<ReturnType<PluginConnections['providers']>>;

export function AddPlugin() {
  useI18n();
  const { connections, inspect } = usePluginApi();
  const [providers, setProviders] = useState<Providers>([]);
  const [oauthUrl, setOauthUrl] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mode, setMode] = useState('remote');
  const [auth, setAuth] = useState('oauth');
  const [key, setKey] = useState('');
  const [result, setResult] = useState<{ url: string; tools: Awaited<ReturnType<PluginConnections['probe']>> }>();
  const [selected, setSelected] = useState<string[]>([]);
  const [command, setCommand] = useState('');
  const [args, setArgs] = useState('');
  const [localTools, setLocalTools] = useState('');
  const [skillUrl, setSkillUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<InstallSource | null>(null);
  const [review, setReview] = useState<{ source: InstallSource; preview: InstallPreview }>();
  async function inspectSkill(source: InstallSource) {
    setBusy(true); setNotice(''); setReview(undefined);
    try {
      const preview = await inspect(source);
      setReview({source, preview});
      if (!preview.skillFiles) setPending(source);
    } catch (error) { setNotice(errorText(error)); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    let live = true;
    void connections?.providers().then(list => { if (live) setProviders(list); })
      .catch((error: unknown) => { if (live) setNotice(errorText(error)); });
    return () => { live = false; };
  }, [connections]);
  async function perform(action: (api: PluginConnections) => Promise<void>) {
    setNotice('');
    if (!connections) { setNotice(t('plugins-market.connectUsingTheDesktopHelperOnThisDevice')); return; }
    setBusy(true);
    try { await action(connections); } catch (error) { setNotice(errorText(error)); }
    finally { setBusy(false); }
  }
  function login(url: string) {
    void perform(async api => {
      await api.login(url);
      setProviders(await api.providers());
      setMcpUrl(url); setResult(undefined); setSelected([]);
      setNotice(t('plugins-market.accountConnectedTestTheConnectionToSeeWhich'));
    });
  }
  function probe() {
    setResult(undefined); setSelected([]);
    void perform(async api => {
      const tools = await api.probe(mcpUrl.trim(), auth === 'key' ? key : undefined, auth === 'none');
      setResult({ url: mcpUrl.trim(), tools }); setKey('');
      if (auth === 'key') setProviders(await api.providers());
    });
  }
  const matches = result && result.url === mcpUrl.trim();
  return <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-5 lg:min-h-[calc(100dvh-3rem)]">
    <h1 className="text-2xl font-semibold text-text">{t('plugins-market.addAndConnect')}</h1>
    <div className="grid grow items-stretch gap-3 lg:grid-cols-3">
      <section className={panel}>
        <h2 className="flex items-center justify-between font-semibold text-text">{t('plugins-market.connectAnAccount')}<small className={badge}>OAuth</small></h2>
        <p className="text-sm text-text-2">{t('plugins-market.signInToTheProviderSRemoteMcp')}</p>
        <ul className="grid gap-1.5">{providers.map(p => <li key={p.url} className="flex min-h-10 items-center justify-between gap-2 rounded-md bg-surface-2 px-3 py-1 text-sm">
          <span>{p.name}</span>{p.connected ? <span className="text-accent-text">{t('plugins-market.connected')}</span>
            : p.oauthSetup ? <small title={p.oauthSetup}>{t('plugins-market.oauthSetupRequired')}</small>
            : <button type="button" disabled={busy} aria-label={p.name + t('plugins-market.connection')} onClick={() => login(p.url)}>{t('plugins-market.connect')}</button>}
        </li>)}</ul>
        <label className={caption}>{t('plugins-market.oauthUrl')}<input className={field} type="url" value={oauthUrl} onChange={e => setOauthUrl(e.target.value)}/></label>
        <Button disabled={busy || !oauthUrl.trim()} onClick={() => login(oauthUrl.trim())}>{t('plugins-market.connectWithOauth')}</Button>
        <p className="mt-auto rounded-md bg-bg p-3 text-xs leading-relaxed text-text-2">{t('plugins-market.signInUsing')}<strong className="text-text">{t('plugins-market.thisDeviceSBrowser')}</strong>{t('plugins-market.yourCredentialsAreStoredInTheHelperOn')}</p>
      </section>
      <section className={panel}>
        <h2 className="flex items-center justify-between font-semibold text-text">{t('plugins-market.addAnMcpServer')}<small className={badge}>{t('plugins-market.remoteOrLocal')}</small></h2>
        <label className={caption}>{t('plugins-market.connectionMethod')}<select className={field} value={mode} onChange={e => setMode(e.target.value)}>
          <option value="remote">{t('plugins-market.remoteHttp')}</option><option value="local">{t('plugins-market.localPcCommand')}</option>
        </select></label>
        {mode === 'remote' ? <>
          <label className={caption}>{t('plugins-market.mcpUrl')}<input className={field} type="url" placeholder="https://…/mcp" disabled={busy} value={mcpUrl}
            onChange={e => { setMcpUrl(e.target.value); setResult(undefined); setSelected([]); setKey(''); }}/></label>
          <label className={caption}>{t('plugins-market.authentication')}<select value={auth} className={field} disabled={busy} onChange={e => { setAuth(e.target.value); setKey(''); setResult(undefined); }}>
            <option value="oauth">{t('plugins-market.oauthConnectedAccount')}</option><option value="key">{t('plugins-market.apiKey')}</option><option value="none">{t('plugins-market.none')}</option>
          </select></label>
          {auth === 'key' && <label className={caption}>{t('plugins-market.apiKey')}<input type="password" autoComplete="off" className={field} value={key} onChange={e => setKey(e.target.value)}/></label>}
          <Button disabled={busy || !mcpUrl.trim() || (auth === 'key' && !key.trim())} onClick={probe}>{t('plugins-market.testConnection')}</Button>
          {matches && <fieldset className="grid gap-2 rounded-md bg-bg p-3 text-sm">
            <legend>{t('plugins-market.connectionTestOther', { length: result.tools.length })}</legend>
            {result.tools.map(tool => <label key={tool.name} className="flex items-start gap-2 break-all">
              <input type="checkbox" checked={selected.includes(tool.name)} onChange={e => setSelected(e.target.checked
                ? [...selected, tool.name] : selected.filter(name => name !== tool.name))}/><span>{tool.name} {tool.description}
                  {tool.effect && <small> · {tool.effect === 'read' ? t('plugins-market.read') : tool.effect === 'write' ? t('plugins-market.write') : t('plugins-market.canDelete')}</small>}</span>
            </label>)}</fieldset>}
          <p className="mt-auto text-xs text-text-2">{t('plugins-market.remoteServersUseHttpsLocalCommandsRunOn')}</p>
          <Button variant="primary" disabled={!matches || !selected.length || busy} onClick={() => setPending({ mcpUrl: mcpUrl.trim(),
            tools: selected, ...(auth === 'none' && { anonymous: true }) })}>{t('plugins-market.chooseToolsToAdd')}</Button>
        </> : <>
          <label className={caption}>{t('plugins-market.executable')}<input className={field} value={command} onChange={e => setCommand(e.target.value)}/></label>
          <label className={caption}>{t('plugins-market.argumentsOnePerLine')}<textarea className={field} value={args} onChange={e => setArgs(e.target.value)}/></label>
          <label className={caption}>{t('plugins-market.toolNamesToInstallCommaSeparated')}<input className={field} value={localTools} onChange={e => setLocalTools(e.target.value)}/></label>
          <p className="text-xs text-text-2">{t('plugins-market.localCommandsRequireDeveloperModeSetOcPlugin')}</p>
          <Button className="mt-auto" variant="primary" disabled={!command.trim() || !localTools.trim()} onClick={() => setPending({ localCommand: command.trim(),
            args: args.split('\n').filter(Boolean), tools: localTools.split(',').map(t => t.trim()).filter(Boolean) })}>{t('plugins-market.addLocalCommand')}</Button>
        </>}
      </section>
      <section className={panel}>
        <h2 className="flex items-center justify-between gap-2 font-semibold text-text">{t('plugins-market.importASkillAsAPlugin')}<small className={badge}>SKILL.md</small></h2>
        <label className={caption}>{t('plugins-market.skillMdUrl')}<input type="url" className={field} disabled={busy} placeholder="https://github.com/owner/skill" value={skillUrl} onChange={e => { setSkillUrl(e.target.value); setReview(undefined); }}/></label>
        <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void inspectSkill({ skillFile: 'folder' })}>{t('plugins-market.chooseFolder')}</Button>
          <Button disabled={busy} onClick={() => void inspectSkill({ skillFile: 'skill' })}>{t('plugins-market.skillMdFile')}</Button></div>
        {review?.preview.skillFiles && <section aria-label={t('plugins-market.inspectionResults')} className="grid gap-2 rounded-md bg-bg p-3 text-sm">
          <h3 className="font-semibold">{t('plugins-market.inspectionResultsAddPlugin', { title: review.preview.title })}</h3>
          <p>{t('plugins-market.skillMdFormatVerifiedUnsignedLocalFile')}</p>
          <p>{t('plugins-market.otherExcludedFromInstallationAndExecution', { length: review.preview.skillFiles.length })}</p>
          <ul className="grid max-h-56 gap-1 overflow-auto">{review.preview.skillFiles.map(file =>
            <li key={file.path} className="break-all">{file.script ? t('plugins-market.scriptWarnings') : t('plugins-market.quarantinedFiles')} · {file.path}
              {file.warnings.map(warning => <span key={warning} className="block text-accent-text">{warning}</span>)}</li>)}</ul>
        </section>}
        <p className="text-xs text-text-2">{t('plugins-market.additionalFilesInTheGithubRepositoryOrFolder')}</p>
        <Button onClick={() => setPending({ file: '' })}>{t('plugins-market.chooseOcpluginFile')}</Button>
        {review?.preview.skillFiles ? <Button className="mt-auto" variant="primary" onClick={() => setPending(review.source)}>{t('plugins-market.reviewResultsAndInstall')}</Button>
          : <Button className="mt-auto" variant="primary" disabled={busy || !skillUrl.trim()} onClick={() => void inspectSkill({ skillUrl: skillUrl.trim() })}>{t('plugins-market.importSkill')}</Button>}
      </section>
    </div>
    {(notice || busy) && <p role="status" className="mt-4 text-sm text-text-2">{busy ? t('plugins-market.waitingForConnection') : notice}</p>}
    {pending && <ConsentSheet external source={pending} inspected={review?.source === pending ? review.preview : undefined}
      onClose={() => setPending(null)} onInstalled={() => { setNotice(t('plugins-market.pluginInstalled')); setPending(null); setReview(undefined); }}/>}
  </div>;
}

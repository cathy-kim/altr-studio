import { useI18n, t } from '../../i18n/index.ts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Plan } from '@opencharacter/core/studio';
import { useStudio, usePluginApi } from '../../studio-context.ts';
import { RunPanel } from './RunPanel.tsx';
import { errorText } from '../../labels.ts';
import type { hasDeclaredFsAccess, scanDanger, PluginManifest } from '@opencharacter/core/studio';
import { useManifestCheck, type ManifestCheck, type ParseManifest } from './manifest-check.ts';
import QRCode from '../../vendor/qr.js';
import { Button } from '../../parts/Button.tsx';
import { StudioDisclosure } from './StudioDisclosure.tsx';
import { StudioSelect } from './StudioSelect.tsx';
import { StudioToggle } from './StudioToggle.tsx';
import { studioField } from './DraftForm.tsx';
import './studio-shared.css';

export const defaultManifest: PluginManifest = { manifestVersion: 1, id: 'my-plugin', get name() { return t('plugins-market.draftPluginName'); }, version: '0.1.0', get command() { return t('plugins-market.draftCommand'); },
  author: { id:'writer',get name() { return t('plugins-market.draftAuthor'); } }, license:'personal', price:{mode:'free'}, chat:false, runs_on:['desktop'],
  contains:{ skills:['skills/main/SKILL.md'], mcp:[] }, tools:[], permissions:{ fs:{ read:[],write:[] },net:[],accounts:[],cost:'subscription',adult:false } };
function previewQr(text: string) {
  const qr = new QRCode(-1,1);
  qr.addData(Array.from(new TextEncoder().encode(text),b => String.fromCharCode(b)).join(''));
  qr.make();
  const n = qr.getModuleCount(), dots: string[] = [];
  for (let y=0; y<n; y++) for (let x=0;x<n;x++) if (qr.isDark(y,x)) dots.push('M'+x+' '+y+'h1v1h-1z');
  return <svg aria-label={t('plugins-market.draftPreviewQrCode')} role="img" className="w-36" viewBox={[-4,-4,n+8,n+8].join(' ')} shapeRendering="crispEdges"><rect x="-4" y="-4" width={n+8} height={n+8} fill="white"/><path d={dots.join('')} fill="black"/></svg>;
}
function DraftPreview({ manifest }: { manifest: PluginManifest }) {
  useI18n();
  const api = usePluginApi();
  const [base, setBase] = useState<string | null>();
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    if (!api.draftPreviewUrl) { setBase(null); return; }
    void api.draftPreviewUrl().then(url => { if (live) setBase(url); })
      .catch(e => { if (live) setError(errorText(e)); });
    return () => { live = false; };
  }, [api]);
  if (error) return <p role="alert">{error}</p>;
  if (base === undefined) return <p role="status">{t('plugins-market.checkingPreviewUrl')}</p>;
  const devices = { desktop: t('plugins-market.desktop'), web: t('plugins-market.web'), mobile: t('plugins-market.phone') };
  const cost = { subscription: t('plugins-market.mySubscription'), external: t('plugins-market.externalAccount'), credit: t('plugins-market.credits') };
  const summary = [...manifest.runs_on.map(d => devices[d]), cost[manifest.permissions.cost], manifest.permissions.adult ? '19+ · Grok' : t('plugins-market.general')].join(' · ');
  try {
    const url = base ? new URL(base) : null;
    if (url) url.hash = new URLSearchParams({ name: manifest.name, command: manifest.command, version: manifest.version, summary }).toString();
    const description = [manifest.name, manifest.command, 'v' + manifest.version, summary].join('\n');
    return <div className="flex flex-wrap items-center gap-4">{previewQr(url?.href ?? description)}<div className="grid gap-2">
      <p>{t('plugins-market.scanWithYourPhoneCameraToPreviewThis')}</p>
      {url ? <a className="text-accent-text underline" href={url.href} target="_blank" rel="noreferrer">{t('plugins-market.openMobilePreview')}</a>
        : <p className="whitespace-pre-line text-sm text-text-2">{description}</p>}
    </div></div>;
  } catch {
    return <p role="alert">{t('plugins-market.couldnTCreateAQrCodeForThis')}</p>;
  }
}
interface ManifestChecks { parseManifest:ParseManifest; hasDeclaredFsAccess:typeof hasDeclaredFsAccess; scanDanger:typeof scanDanger }
/** 비동기 검사(데스크톱 메인 프로세스)의 첫 답이 오기 전. 통과하지 않은 것으로 보인다. */
const NOT_CHECKED: ManifestCheck = { ok: false, issues: [] };
export function ManifestEditor({ source, previous, change, tools, children, sale, workLink }: { tools:ManifestChecks; source: string; previous: string; change(text:string): void; children: ReactNode; sale(version: ReactNode): ReactNode; workLink:ReactNode }) {
  useI18n();
  const {parseManifest,hasDeclaredFsAccess,scanDanger} = tools;
  const api = usePluginApi(), {engine} = useStudio();
  const [plan,setPlan] = useState<Plan>(), [sample,setSample] = useState(t('plugins-market.readTheOpeningScene')), [preparing,setPreparing] = useState(false);
  const active = useRef<string|null>(null);
  const [showPreview,setShowPreview] = useState(false), [tested,setTested] = useState(''), [probe,setProbe] = useState('audio/scene.wav');
  const [action,setAction] = useState('read');
  useEffect(() => { setTested(''); }, [source]);
  let manifest: PluginManifest;
  const code = <div key="source" className="grid gap-3">{children}</div>;
  let editable = true;
  try {
    const value = JSON.parse(source);
    editable = Array.isArray(value?.permissions?.fs?.read) && Array.isArray(value.permissions.fs.write) && Array.isArray(value.permissions.net) && Array.isArray(value.runs_on);
    manifest = editable ? value : defaultManifest;
  } catch { editable = false; manifest = defaultManifest; }
  const m = manifest, perms = m.permissions;
  const patch = (value: Partial<PluginManifest>) => change(JSON.stringify({ ...m,...value },null,2));
  const toggled = <T extends string,>(list: T[], key:T) => list.includes(key) ? list.filter(i => i !== key) : [...list,key];
  // 비동기 검사(데스크톱)의 첫 답이 오기 전에는 검사 중이다. 실패로 보이지 않게 따로 표시하고, 통과가 필요한 조작은 기다린다.
  const result = useManifestCheck(parseManifest, editable ? { ...m, originConfirmed:true } : null);
  const checking = result === undefined;
  const checked = result ?? NOT_CHECKED;
  let before: Record<string,unknown> = {};
  try { before = JSON.parse(previous) ?? {}; } catch { before = {}; }
  const changed = Object.keys(m).filter(k => JSON.stringify(Reflect.get(m,k)) !== JSON.stringify(before[k]));
  const danger = checked.ok ? checked.manifest.contains.mcp.flatMap(s => s.transport === 'stdio' ? scanDanger(s.command,s.args) : []) : [];
  const version = <section aria-label={t('plugins-market.compareVersions')} className="relative min-w-0">
    <StudioDisclosure floating ariaLabel={t('plugins-market.compareVersions')} summary={<>v{String(before.version ?? t('plugins-market.draft'))} → v{m.version}</>}><div className="absolute bottom-full right-0 z-10 mb-1 max-h-60 w-60 overflow-auto rounded-md border border-line bg-surface p-2 text-xs">
      {changed.length ? changed.map(k => <div className="grid gap-1 border-b border-line py-1" key={k}><b>{k}</b><code className="break-all">{JSON.stringify(before[k]) ?? t('plugins-market.none')}</code><code className="break-all">{JSON.stringify(Reflect.get(m,k))}</code></div>) : <p>{t('plugins-market.noChanges')}</p>}
    </div></StudioDisclosure></section>;
  return <div className="author-editor grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(21rem,32%)]">
    <section aria-label={t('plugins-market.editCode')} className="grid min-w-0 gap-3 rounded-lg bg-surface p-4">
    <div hidden={!editable} className={editable ? 'grid gap-2 text-sm sm:grid-cols-2' : 'hidden'}>
      <label>{t('plugins-market.pluginName')}<input className={studioField} value={m.name} onChange={e => patch({name:e.target.value})}/></label>
      <label>{t('plugins-market.versionManifestEditor')}<input className={studioField} value={m.version} onChange={e => patch({version:e.target.value})}/></label>
      <div>{(['desktop','web','mobile'] as const).map((d,i) => <StudioToggle key={d} className="studio-toggle-inline" label={[t('plugins-market.desktop'),t('plugins-market.web'),t('plugins-market.phone')][i]} checked={m.runs_on.includes(d)} onChange={() => patch({runs_on:toggled(m.runs_on,d)})}/>)}</div>
      <StudioToggle label={t('plugins-market.useInChat')} checked={m.chat} onChange={next => patch({chat:next})}/>
      {(['read','write'] as const).map(access => <fieldset key={access}><legend>{t('plugins-market.files')}{access === 'read' ? t('plugins-market.read') : t('plugins-market.write')}</legend>{['pack:**','pack:audio/**','pack:assets/**','refs:**','plugin:**'].map(path => <StudioToggle key={path} label={path} checked={perms.fs[access].includes(path)} onChange={() => patch({permissions:{ ...perms,fs:{ ...perms.fs,[access]:toggled(perms.fs[access],path) } }})}/>)}</fieldset>)}
      <label>{t('plugins-market.networkDomains')}<input className={studioField} value={perms.net.join(',')} onChange={e => patch({permissions:{ ...perms,net:e.target.value ? e.target.value.split(',') : [] }})}/></label>
      <StudioSelect label={t('plugins-market.costCategory')} value={perms.cost} onChange={next => patch({permissions:{ ...perms,cost:next as typeof perms.cost }})} options={[{value:'subscription',label:t('plugins-market.mySubscription')},{value:'external',label:t('plugins-market.externalAccount')},{value:'credit',label:t('plugins-market.credits')}]}/>
      <StudioToggle label={t('plugins-market.adultsOnlyGrokOnly')} checked={perms.adult} onChange={next => patch({permissions:{ ...perms,adult:next,...(next && {accounts:['grok']}) }})}/>
    </div>
    {code}</section>
    <aside data-testing-versions aria-label={t('plugins-market.testingAndVersions')} className="grid min-w-0 gap-3 text-sm">
    <section data-local-test aria-label={t('plugins-market.localTest')} className="grid gap-2 rounded-lg bg-surface p-3"><h3 className="font-semibold">{t('plugins-market.localTest')}</h3>
    <div className="flex flex-wrap items-end gap-1"><label className="min-w-0 flex-1">{t('plugins-market.pathWithinPack')}<input className={studioField + ' w-full'} value={probe} onChange={e => { setTested('');setProbe(e.target.value); }}/></label><StudioSelect label={t('plugins-market.testAccess')} value={action} onChange={next => {setTested('');setAction(next);}} options={[{value:'read',label:t('plugins-market.read')},{value:'write',label:t('plugins-market.write')}]}/>
      <Button disabled={checking} onClick={() => { if (!checked.ok) { setTested(t('plugins-market.manifestValidationFailed')); return; }
        const finding = hasDeclaredFsAccess(perms,action+':pack',probe);
        const danger = checked.manifest.contains.mcp.flatMap(s => s.transport === 'stdio' ? scanDanger(s.command,s.args) : []);
        setTested(t('plugins-market.fileAccess') + (finding ? t('plugins-market.allowed') : t('plugins-market.deny')) + t('plugins-market.riskyCommands') + danger.length + t('plugins-market.transactions')); }}>{t('plugins-market.testRun')}</Button>{tested && <p role="status">{tested}</p>}</div>
    {checked.ok && <section className="grid gap-2">{plan ? <RunPanel plan={plan} active={active} onEdit={()=>setPlan(undefined)}/> : <>
      <label>{t('plugins-market.testInput')}<input className={studioField} value={sample} onChange={e=>setSample(e.target.value)}/></label>
      <Button disabled={preparing || !sample.trim()} onClick={async()=>{setPreparing(true);try {
        const provider = (await engine.connections()).find(c=>c.connected && (!m.permissions.adult || c.id==='grok') && (!m.permissions.accounts.length || m.permissions.accounts.includes(c.id)));
        if (!provider) throw new Error(t('plugins-market.checkTheConnectionForTheDeclaredAccount'));
        setPlan(await api.plan({text:m.command+' '+sample,connection:provider.id,refs:[],mentions:[],testManifest:checked.manifest}));
      } catch(e) {setTested(errorText(e));} finally {setPreparing(false);} }}>{t('plugins-market.testInstalledVersion')}</Button></>}</section>}
    {checked.ok && <><Button aria-expanded={showPreview} onClick={() => setShowPreview(value => !value)}>{t('plugins-market.qrPreview')}</Button>
      {showPreview && <DraftPreview manifest={checked.manifest}/>}</>}</section>
    <section aria-label={t('plugins-market.prepublicationChecks')} className="grid gap-1 rounded-lg bg-surface p-3"><h3 className="font-semibold">{t('plugins-market.prepublicationChecks')}</h3>
      <p>{checking ? t('plugins-market.checkingPermissionsAndManifestFormat') : checked.ok ? t('plugins-market.permissionFormatVerified') : t('plugins-market.checkPermissionsAndManifestFormat')}{t('plugins-market.riskyCommandsManifestEditor', { length: danger.length })}</p>
      <p>{t('plugins-market.signatureServerSignsWithEd25519OnRegistration')}</p>
      {!m.demo && <p className="text-accent-text">{t('plugins-market.warningNoDemoAvailable')}</p>}
    </section>
    {sale(version)}
    {workLink}
      <p className="text-xs text-text-2">{t('plugins-market.installingAnUpdateThatAddsPermissionsRequiresYour')}</p>
    </aside></div>;
}

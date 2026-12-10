import { useI18n, t } from '../../i18n/index.ts';
import type { ConnectionId, DraftInput, Rating, ReferenceMeta, StudioEditor } from '@opencharacter/core/studio';
import { useEffect, useState } from 'react';
import { useStudio } from '../../studio-context.ts';
import { errorText, PROVIDER_LABELS, RATING_LABELS } from '../../labels.ts';
import { RefsAttach } from './RefsAttach.tsx';
import { StudioPopover } from './StudioPopover.tsx';
import { StudioToggle } from './StudioToggle.tsx';
import './studio-shared.css';

export const studioField = 'min-w-0 rounded-md border border-line bg-bg px-3 py-2 text-sm text-text';
export function DraftForm({ editor, kind, setKind, created, pickReference }: { editor: StudioEditor; kind: DraftInput['kind']; setKind(kind: DraftInput['kind']): void; created(id: string, sourceForm: HTMLFormElement, autoPreview:boolean): Promise<void>; pickReference?: (()=>Promise<string|null>) | undefined }) {
  useI18n();
  const {engine} = useStudio();
  const [draft, setDraft] = useState({ name: '', persona: '', genre: t('plugins-editor.romance'), role: t('plugins-editor.guest'), lore: '', speech:'' });
  const [refs,setRefs] = useState<ReferenceMeta[]>([]), [attaching,setAttaching] = useState(false);
  const [rating,setRating] = useState<Rating>('all'), [provider,setProvider] = useState<ConnectionId>('claude');
  const [exampleCount,setExampleCount] = useState(3), [autoPreview,setAutoPreview] = useState(true);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    void engine.connections().then(rows => {
      const preferred = (['claude','chatgpt','grok','openai-compatible'] as const).find(id=>rows.some(row=>row.id===id && row.connected));
      if (live && preferred) setProvider(preferred);
    }).catch(cause=>{if(live)setError(errorText(cause));});
    return ()=>{live=false;};
  },[engine]);
  const selectedProvider = rating === '19' ? 'grok' : provider;
  const [refsOpen, setRefsOpen] = useState(false);
  const refsLabel = refs.length ? refs[0]!.title + (refs.length > 1 ? t('plugins-editor.and') + (refs.length - 1) : '') : t('plugins-editor.selectReferences');
  return <form className="studio-draft-form" onSubmit={async e => {
    e.preventDefault(); setBusy(true); setError('');
    const source = e.currentTarget;
    try { await created(await editor.create({ ...draft, kind, rating, provider:selectedProvider, refs:refs.map(ref=>ref.id), exampleCount, autoPreview }), source, autoPreview); } catch (cause) { setError(errorText(cause)); } finally { setBusy(false); }
  }}>
    <fieldset disabled={busy} className="studio-draft-fields">
      <div className="studio-draft-kind" role="group" aria-label={t('plugins-editor.creationTools')}>{(['character','story'] as const).map(option =>
        <button key={option} type="button" className="studio-mini" aria-pressed={kind === option} onClick={() => setKind(option)}>{option === 'story' ? t('plugins-editor.story') : t('plugins-editor.character')}</button>)}
        <button type="button" className="studio-mini" disabled title={t('plugins-editor.3dWorldsArenTSupported')}>{t('plugins-editor.3dComingLater')}</button></div>
      <div className="studio-draft-refs">
        <button type="button" className="studio-draft-refs-toggle" aria-expanded={refsOpen} onClick={() => setRefsOpen(open => !open)}>
          <span>{t('plugins-editor.referencesPdfsDocumentsImagesLinks')}</span><small>{refsLabel}</small></button>
        {refsOpen && <RefsAttach selected={refs} pickReference={pickReference} onBusy={setAttaching} filter="all" onFilter={undefined}
          onToggle={(ref,on)=>setRefs(list=>on ? [...list.filter(r=>r.id!==ref.id),ref] : list.filter(r=>r.id!==ref.id))}/>}
      </div>
      <div className="studio-draft-grid">
        {([['genre',t('plugins-editor.genre')], ['role',t('plugins-editor.partnerRole')], ['speech',t('plugins-editor.speechStyle')]] as const).map(([key,label]) =>
          <label key={key}>{label}<input required={key !== 'speech'} maxLength={4000} value={draft[key]} placeholder={key==='speech'?t('plugins-editor.auto'):label} onChange={e => setDraft({ ...draft, [key]: e.target.value })} /></label>)}
        <StudioPopover label={t('plugins-editor.rating')} value={rating} options={Object.entries(RATING_LABELS).map(([id,label]) => ({ label, value: id }))} onChange={next => setRating(next as Rating)} />
      </div>
      <label className="studio-draft-wide">{t('plugins-editor.workTitle')}<input required maxLength={160} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
      <label className="studio-draft-wide">{t('plugins-editor.characterDescription')}<textarea required maxLength={4000} rows={3} placeholder={t('plugins-editor.describeYourCharacter')} value={draft.persona} onChange={e => setDraft({...draft,persona:e.target.value})}/></label>
      <div className="studio-draft-grid">
        <StudioPopover label={t('plugins-editor.model')} value={selectedProvider} disabled={rating==='19'} options={Object.entries(PROVIDER_LABELS).map(([id,title]) => ({ label: title, value: id }))} onChange={next => setProvider(next as ConnectionId)} />
        <StudioPopover label={t('plugins-editor.exampleDialogue')} value={String(exampleCount)} options={[0,1,2,3,4,5,6].map(n => ({ label: String(n) }))} onChange={next => setExampleCount(Number(next))} />
        <label>{t('plugins-editor.loreSettings')}<input maxLength={4000} placeholder={t('plugins-editor.auto')} value={draft.lore} onChange={e=>setDraft({...draft,lore:e.target.value})}/></label>
      </div>
      <StudioToggle checked={autoPreview} onChange={setAutoPreview} label={t('plugins-editor.automaticChatPreview')} description={t('plugins-editor.startAChatPreviewRightAfterCreation')} />
      <div className="studio-draft-submit"><small>{t('plugins-editor.freeAiCostsUseYourConnectedSubscriptionRefine')}</small>
        <button type="submit" className="studio-button studio-button-white" disabled={attaching}>{t('plugins-editor.create')}</button></div>
    </fieldset>
    {error && <p role="alert" className="studio-li-error">{error}</p>}
  </form>;
}

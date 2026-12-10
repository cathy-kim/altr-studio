import { useI18n, t } from '../../i18n/index.ts';
import type { ReferenceMeta } from '@opencharacter/core/studio';
import { useEffect, useState } from 'react';
import { usePluginApi } from '../../studio-context.ts';
import { errorText } from '../../labels.ts';
import { StudioToggle } from './StudioToggle.tsx';
import { Button } from '../../parts/Button.tsx';

type ReferenceFilter = 'all' | 'images' | 'cover';

export function selectableReference(ref: ReferenceMeta, filter: ReferenceFilter) {
  if (filter === 'all') return true;
  return ref.kind === 'image' && (filter === 'images' || ref.coverEligible === true);
}

interface RefsAttachProps {
  selected: ReferenceMeta[];
  onToggle: (ref: ReferenceMeta, checked: boolean) => void;
  pickReference: (() => Promise<string | null>) | undefined;
  onBusy: (busy: boolean) => void;
  filter: ReferenceFilter;
  onFilter: ((imagesOnly: boolean) => void) | undefined;
}
export function RefsAttach({ selected, onToggle, pickReference, onBusy, filter, onFilter }: RefsAttachProps) {
  useI18n();
  const { refs } = usePluginApi();
  const [items, setItems] = useState<ReferenceMeta[]>([]);
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = [...items, ...selected.filter(ref => !items.some(item => item.id === ref.id))];
  const imagesOnly = filter !== 'all';
  const visible = imagesOnly ? all.filter(r => r.kind === 'image') : all;
  useEffect(() => {
    let live = true;
    void refs.list('studio').then(list => {
      if (live) setItems(current => [...current, ...list.filter(r => !current.some(c => c.id === r.id))]);
    }).catch(e => { if (live) setError(errorText(e)); });
    return () => { live = false; };
  }, [refs]);
  async function attach(pick: boolean) {
    setError(''); setBusy(true); onBusy(true);
    try {
      const source = pick ? await pickReference?.() : path.trim();
      if (!source) return;
      const ref = await refs.import(source, 'studio');
      setItems(list => [...list.filter(r => r.id !== ref.id), ref]);
      if (!selectableReference(ref, filter)) {
        setError(filter === 'cover' ? ref.title + t('plugins-studio.cannotBeAttachedToTheCoverChooseA')
          : ref.title + t('plugins-studio.isNotAnImage'));
      } else {
        onToggle(ref, true);
      }
      setPath('');
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); onBusy(false); }
  }
  return <fieldset className="grid gap-2" disabled={busy}>
    <legend className="mb-2 font-medium">{imagesOnly ? t('plugins-studio.artStyle') : t('plugins-studio.references')}</legend>
    <div className="flex flex-wrap gap-2">
      <input aria-label={t('plugins-studio.filePathOrLink')} placeholder={t('plugins-studio.filePathOrLink')} value={path} onChange={e => setPath(e.target.value)}
        className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3" />
      <Button onClick={() => void attach(false)} disabled={!path.trim()}>{t('plugins-studio.attach')}</Button>
      {pickReference && <Button onClick={() => void attach(true)}>{t('plugins-studio.chooseFile')}</Button>}
    </div>
    {onFilter && <div className="flex flex-wrap gap-2">
      <Button aria-pressed={!imagesOnly} onClick={() => onFilter(false)}>{t('plugins-studio.allReferences')}</Button>
      <Button aria-pressed={imagesOnly} onClick={() => onFilter(true)}>{t('plugins-studio.artStyle')}</Button>
    </div>}
    {imagesOnly && !visible.length && <p className="text-sm text-text-2">{t('plugins-studio.noArtStyleImagesAttached')}</p>}
    {visible.map(r => <StudioToggle key={r.id} label={r.title} disabled={!selectableReference(r, filter)} checked={selected.some(ref => ref.id === r.id)}
      description={!selectableReference(r, filter) ? t('plugins-studio.coversSupportPngJpegAndWebpOnly') : undefined} onChange={next => onToggle(r, next)} />)}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}

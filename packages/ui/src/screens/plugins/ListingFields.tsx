import { useI18n, t } from '../../i18n/index.ts';
import type { Pack, PluginManifest } from '@opencharacter/core/studio';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { StudioSelect } from './StudioSelect.tsx';
import { useStudio } from '../../studio-context.ts';

export type ListingInfo = NonNullable<PluginManifest['listing']>;
const fields = 'grid gap-1 text-xs [&_input]:w-full [&_input]:rounded-md [&_input]:bg-bg [&_input]:p-1.5 [&_select]:rounded-md [&_select]:bg-bg [&_select]:p-1.5';

async function listingImage(file: File) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 128 * 1024) {
    throw new Error(t('plugins-publish.chooseAPngJpegOrWebpImageUp'));
  }
  return new Promise<string>((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(t('plugins-publish.couldnTReadTheImage')));
    reader.readAsDataURL(file);
  });
}

interface Props {
  info: ListingInfo;
  change: Dispatch<SetStateAction<ListingInfo>>;
  busy(value:boolean): void;
  pack?: Pack;
  work: PluginManifest;
  note: string;
  changeNote(note: string): void;
}
export function ListingFields({ info, change, busy, pack, work, note, changeNote }: Props) {
  useI18n();
  const {packAsset} = useStudio();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const cover = info.cover || (pack?.manifest.cover && packAsset?.(pack.manifest.id,pack.manifest.cover));
  async function readImages(files: File[], isCover: boolean) {
    if (!files.length) return;
    setError(''); setLoading(true); busy(true);
    try {
      if (!isCover && files.length > 3) throw new Error(t('plugins-publish.chooseUpToThreePreviews'));
      const images = await Promise.all(files.map(listingImage));
      change(current=>isCover ? { ...current, cover: images[0]! } : { ...current, previews: images });
    } catch (e) { setError(e instanceof Error ? e.message : t('plugins-publish.couldnTReadTheImage')); }
    finally { setLoading(false); busy(false); }
  }
  return <section aria-label={t('plugins-publish.listingDetails')} className="grid gap-2 border-t border-line pt-3">
    <h3 className="font-semibold">{t('plugins-publish.listingDetails')}</h3>
    <fieldset disabled={loading} className="flex items-start gap-2">
      <label className="relative grid aspect-[3/4] w-[72px] shrink-0 cursor-pointer place-content-end overflow-hidden rounded-md bg-surface-2 p-1 text-xs focus-within:outline">
        {cover && <img src={cover} alt={t('plugins-publish.listingCover')} className="absolute inset-0 h-full w-full object-cover"/>}
        <span className="relative bg-bg px-1">{t('plugins-publish.cover34ListingFields')}</span>
        <input type="file" aria-label={t('plugins-publish.cover34ListingFields')} accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => void readImages(Array.from(e.target.files ?? []), true)}/>
      </label>
      <div className="flex min-w-0 flex-wrap items-start gap-1">{info.previews?.map((src,i) => <img key={i} src={src} alt={t('plugins-publish.preview') + (i+1)} className="h-14 w-10 rounded-sm object-cover"/>)}
        <label className="cursor-pointer rounded-md bg-surface-2 p-2 text-xs focus-within:outline">{t('plugins-publish.previewListingFields')}<input className="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={e => void readImages(Array.from(e.target.files ?? []), false)}/>
        </label></div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <label className={fields}>{t('plugins-publish.description')}<input maxLength={500} value={info.description ?? ''} onChange={e => change({...info,description:e.target.value})}/></label>
    <TagField tags={info.tags ?? []} change={tags => change({...info,tags})}/>
    <p>{t('plugins-publish.ratingListingFields')}{work.permissions.adult ? t('plugins-publish.adultsOnlyPaidGrok') : pack?.manifest.rating === '15' ? t('plugins-publish.ages15') : t('plugins-publish.allAges')}</p>
    <label className={fields}>{t('plugins-publish.vChanges', { version: work.version })}<input value={note} maxLength={500} onChange={e => changeNote(e.target.value)}/></label>
    <StudioSelect label={t('plugins-publish.visibility')} value={info.visibility ?? 'public'} onChange={next => change({...info,visibility:next as ListingInfo['visibility']})}
      options={[{value:'public',label:t('plugins-publish.public')},{value:'unlisted',label:t('plugins-publish.unlisted')},{value:'private',label:t('plugins-publish.privateTest')}]}/>
    <label className={fields}>{t('plugins-publish.originalListingIdDerivativeWorks')}<input value={info.sourcePluginId ?? ''} maxLength={64} onChange={e => {
      const { sourcePluginId: _previous, ...rest } = info;
      const id = e.target.value.trim();
      change(id ? { ...rest, sourcePluginId: id } : rest);
    }}/></label>
  </section>;
}
function TagField({tags, change}: { tags: string[]; change(value:string[]): void }) {
  useI18n();
  const [text, setText] = useState(tags.join(', '));
  return <label className={fields}>{t('plugins-publish.tagsAndGenres')}<input value={text} maxLength={200} onChange={e => {
    setText(e.target.value); change(e.target.value.split(',').map(s=>s.trim()).filter(Boolean));
  }}/></label>;
}

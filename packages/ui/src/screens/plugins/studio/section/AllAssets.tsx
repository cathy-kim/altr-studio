import { useEffect, useState } from 'react';
import { t } from '../../../../i18n/index.ts';
import { useStudio } from '../../../../studio-context.ts';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import type { HomeWork } from '../home/home-model.ts';

const IMAGE = /\.(png|jpe?g|webp|gif|avif)$/iu;

interface AssetEntry { readonly packId: string; readonly path: string; readonly src: string }

/**
 * Studio › 모든 에셋: 모든 작품의 그림을 원본 비율로 한 격자에 모은다. 작품으로 거르고, 그림을 누르면 그 작품의 작업 화면이
 * 에셋 탭으로 열린다(작업 화면 탭 '에셋' 은 그 작품 것, 이 화면은 앱 전체: 이름을 갈라 같은 이름 목적지 둘을 두지 않는다).
 */
export function AllAssets({ works, onOpenAssets }: { readonly works: readonly HomeWork[]; readonly onOpenAssets: (packId: string) => void }) {
  const { pluginApi, packAsset } = useStudio();
  const editor = pluginApi?.editor;
  const [entries, setEntries] = useState<readonly AssetEntry[] | null>(null);
  const [work, setWork] = useState<string>('all');
  const ids = works.map(w => w.id).join('\n');
  useEffect(() => {
    let live = true;
    const list = ids ? ids.split('\n') : [];
    void Promise.all(list.map(async packId => {
      const paths = await editor?.assets(packId).catch(() => []) ?? [];
      return paths.filter(path => IMAGE.test(path)).map(path => ({ packId, path, src: packAsset ? packAsset(packId, path) : path }));
    })).then(groups => { if (live) setEntries(groups.flat()); });
    return () => { live = false; };
  }, [editor, packAsset, ids]);
  const title = (packId: string) => works.find(w => w.id === packId)?.title ?? '';
  if (!entries) return <p className="oc-sv5s-muted" role="status">{t('plugins-studio.v5AllAssetsLoading')}</p>;
  const withPictures = works.filter(w => entries.some(e => e.packId === w.id));
  const shown = work === 'all' ? entries : entries.filter(e => e.packId === work);
  return <div className="oc-sv5s-stack" data-studio="all-assets">
    <p className="oc-sv5s-muted">{t('plugins-studio.v5AllAssetsHint')}</p>
    {withPictures.length > 1 ? <div className="oc-sv5s-filter" role="radiogroup" aria-label={t('plugins-studio.v5NavWorks')}>
      {[{ id: 'all', title: t('plugins-studio.v5WorksFilterAll') }, ...withPictures].map(w => <button key={w.id} type="button" role="radio" aria-checked={w.id === work}
        className="oc-sv5s-filter__item" data-studio="assets-filter" data-value={w.id} onClick={() => setWork(w.id)}>{w.title}</button>)}
    </div> : null}
    {shown.length ? <ul className="oc-sv5s-assets">
      {shown.map(entry => <li key={entry.packId + '/' + entry.path}>
        <button type="button" className="oc-sv5s-asset" data-studio="all-assets-item" data-work={entry.packId}
          aria-label={t('plugins-studio.v5AllAssetsOpen', { title: title(entry.packId) })} onClick={() => onOpenAssets(entry.packId)}>
          <AssetImg src={entry.src} alt="" />
        </button>
      </li>)}
    </ul> : <p className="oc-sv5s-muted" data-studio="all-assets-empty">{t('plugins-studio.v5AllAssetsEmpty')}</p>}
  </div>;
}

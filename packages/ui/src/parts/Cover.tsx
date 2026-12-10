import { useState } from 'react';
import type { PackListing } from '@opencharacter/core/studio';
import { initialOf } from './initial.ts';
import { useAssetSrc } from './asset-src.ts';

export function marketCover(item?: PackListing | null) {
  if (item?.hasCover) return 'oc-asset://market-cover/' + encodeURIComponent(item.pluginId) + '/' + encodeURIComponent(item.version);
}

export interface CoverProps {
  src?: string;
  title: string;
  ratio: '3/4';
  className?: string;
}

/** 세로 표지. 그림이 없거나 못 읽으면 제목 첫 글자로 자리를 채운다. */
export function Cover({ src: raw, title, className = '' }: CoverProps) {
  const src = useAssetSrc(raw);
  const [broken, setBroken] = useState(false);
  const showImage = src !== undefined && src !== '' && !broken;
  return (
    <div className={`relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-surface-2 ${className}`}>
      {showImage ? (
        <img loading="lazy" src={src} alt={title} className="h-full w-full object-cover" onError={() => setBroken(true)} />
      ) : (
        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-4xl font-semibold text-text-3">
          {initialOf(title)}
        </span>
      )}
    </div>
  );
}

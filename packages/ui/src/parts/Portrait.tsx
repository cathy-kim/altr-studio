import { useState } from 'react';
import { initialOf } from './initial.ts';
import { useAssetSrc } from './asset-src.ts';

export interface PortraitProps {
  src?: string;
  name: string;
  size: 28 | 32 | 36 | 40 | 44 | 56 | 80 | 96;
  /** 지금 말하는 인물 같은 강조 테. */
  ring?: boolean;
}

/** 인물 초상. 반경 full 은 이 부품에서만 쓴다. */
export function Portrait({ src: raw, name, size, ring = false }: PortraitProps) {
  const src = useAssetSrc(raw);
  const [broken, setBroken] = useState(false);
  const showImage = src !== undefined && src !== '' && !broken;
  const outline = ring ? 'outline-2 outline-offset-2 outline-story-key' : '';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 text-sm font-semibold text-text-2 ${outline}`}
      style={{ width: size, height: size }}
    >
      {showImage ? <img src={src} alt={name} className="h-full w-full object-cover" onError={() => setBroken(true)} /> : <span aria-hidden="true">{initialOf(name)}</span>}
    </span>
  );
}

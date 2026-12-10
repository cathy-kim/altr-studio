import type { ImgHTMLAttributes } from 'react';
import { useAssetSrc } from './asset-src.ts';

/** 팩 그림 하나. 원격(웹)에서는 PC 에서 받은 뒤에 그리고, 받기 전이나 실패하면 아무것도 그리지 않는다(자리는 부모가 채운다). */
export function AssetImg({ src, alt, ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: string | undefined; alt: string }) {
  const shown = useAssetSrc(src);
  return shown ? <img {...rest} src={shown} alt={alt} /> : null;
}

import { useProductSlots } from '../product-slots.tsx';

/** 공개 빌드에 보이는 앱 이름. 상표 로고·심볼은 넣지 않는다(TRADEMARKS.md: 갈래 빌드는 이름과 로고를 바꾼다). */
export const PRODUCT_NAME = 'ALTR Studio';

/**
 * 앱 이름 표시. 본 앱은 상표 락업(심볼 + 워드마크)을 ProductSlots.BrandMark 로 끼우고,
 * 공개 빌드는 글자 이름만 그린다. 갈래 빌드는 PRODUCT_NAME 한 곳만 바꾸면 된다.
 */
export function BrandMark({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const Mark = useProductSlots().BrandMark;
  if (Mark) return <Mark size={size} />;
  return <span data-brand="text" className={`font-semibold tracking-tight ${size === 'md' ? 'text-xl' : 'text-base'}`}>{PRODUCT_NAME}</span>;
}

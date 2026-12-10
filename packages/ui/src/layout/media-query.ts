import { useSyncExternalStore } from 'react';

/** 창 너비 같은 미디어 쿼리가 지금 맞는지. matchMedia 가 없으면(테스트 환경) 맞지 않는다고 본다. */
export function useMediaQuery(query: string): boolean {
  const subscribe = (notify: () => void) => {
    const media = globalThis.matchMedia?.(query);
    media?.addEventListener('change', notify);
    return () => media?.removeEventListener('change', notify);
  };
  return useSyncExternalStore(subscribe, () => globalThis.matchMedia?.(query).matches ?? false, () => false);
}

import { useSyncExternalStore } from 'react';

const query = '(max-width: 899px)';
function subscribe(notify: () => void) {
  const media = globalThis.matchMedia?.(query);
  media?.addEventListener('change', notify);
  return () => media?.removeEventListener('change', notify);
}

export function useMobileViewport() {
  return useSyncExternalStore(subscribe, () => globalThis.matchMedia?.(query).matches ?? false, () => false);
}

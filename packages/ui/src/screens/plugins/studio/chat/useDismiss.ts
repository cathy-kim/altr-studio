import { useEffect, useRef, type RefObject } from 'react';

/** Closes an open popover on a pointer press outside `ref` or on Escape. */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) latest.current(); };
    // 처리한 Esc 는 표시해(preventDefault) 뒤에 있는 안내·창이 같은 Esc 로 함께 닫히지 않게 한다.
    const esc = (e: KeyboardEvent) => { if (e.key !== 'Escape' || e.defaultPrevented) return; e.preventDefault(); latest.current(); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [ref, open]);
}

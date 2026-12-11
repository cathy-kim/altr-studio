import { useEffect, useRef, type RefObject } from 'react';

export const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 열린 모달 차례. 맨 위 모달만 Esc·Tab 을 받는다(창 위에 창이 떠도 한 번에 하나만 닫힌다). */
const stack: symbol[] = [];

/** 지금 맨 위에 열린 모달이 있는지. 바깥 단축키가 모달 위로 새지 않게 본다. */
export function hasOpenModal(): boolean {
  return stack.length > 0;
}

/** 처음 초점을 줄 요소: 본문의 첫 입력 요소, 없으면 닫기 버튼, 그것도 없으면 창. 끌기 손잡이(제목 줄)는 건너뛴다. */
function firstFocus(panel: HTMLElement): HTMLElement {
  const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => !el.hasAttribute('data-dialog-handle'));
  return items.find(el => !el.hasAttribute('data-dialog-close')) ?? items[0] ?? panel;
}

/**
 * 처음 초점 자리. first: 본문의 첫 입력 요소(직접 연 창). panel: 창 자체(tabIndex=-1).
 * 스스로 뜨는 확인·동의 창이나 좁은 화면의 시트는 panel 로 둔다: 치던 키(스페이스·Enter)가 토글·버튼을 누르지 않고,
 * 모바일에서 입력칸 키보드가 저절로 올라오지 않는다. Tab 한 번이면 첫 요소로 간다.
 */
export type InitialFocus = 'first' | 'panel';

/**
 * 모달의 초점·키보드 기본 동작: 열리면 안쪽에 초점, Tab 은 창 안을 돌고, Esc 로 닫고, 닫히면 연 자리로 초점을 돌려준다.
 * onClose 가 매번 새 함수여도 다시 초점을 옮기지 않는다.
 */
export function useModalFocus(open: boolean, panel: RefObject<HTMLElement | null>, onClose: () => void, closeOnEscape = true, initialFocus: InitialFocus = 'first'): void {
  const latest = useRef(onClose);
  const escape = useRef(closeOnEscape);
  useEffect(() => { latest.current = onClose; escape.current = closeOnEscape; });
  useEffect(() => {
    if (!open) return undefined;
    const id = Symbol('modal');
    stack.push(id);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (panel.current && !panel.current.contains(document.activeElement)) (initialFocus === 'panel' ? panel.current : firstFocus(panel.current)).focus();
    const onKey = (event: KeyboardEvent): void => {
      if (stack.at(-1) !== id) return;
      if (event.key === 'Escape') {
        if (event.defaultPrevented || !escape.current) return;
        event.preventDefault();
        latest.current();
        return;
      }
      // 초점 가두기: Tab 이 창 밖으로 나가지 않고 처음과 끝을 돈다.
      const box = panel.current;
      if (event.key !== 'Tab' || !box) return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const head = items[0];
      const tail = items.at(-1);
      if (!head || !tail) { event.preventDefault(); box.focus(); return; }
      const now = document.activeElement;
      const inside = now instanceof Node && box.contains(now);
      if (event.shiftKey && (!inside || now === head || now === box)) { event.preventDefault(); tail.focus(); }
      else if (!event.shiftKey && (!inside || now === tail)) { event.preventDefault(); head.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const at = stack.indexOf(id);
      if (at >= 0) stack.splice(at, 1);
      if (opener?.isConnected) opener.focus();
    };
  }, [open, panel, initialFocus]);
}

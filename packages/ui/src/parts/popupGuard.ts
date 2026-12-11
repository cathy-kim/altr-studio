import { useEffect, useLayoutEffect, type RefObject } from 'react';
import { nudgeIntoView } from './floating.ts';

/** 트리거에 붙어 뜨는 팝업: 메뉴·목록 상자·모달이 아닌 대화 상자(팝오버)·직접 표시한 것. */
export const POPUP_SELECTOR = '[role="menu"], [role="listbox"], [role="dialog"]:not([aria-modal="true"]), [data-popup]';

const NUDGED = 'ocNudge';

/** 앞서 준 translate(px). data-oc-nudge="dx dy" 로 남긴다. 다른 코드가 translate 를 지웠으면 옮긴 것이 없다. */
function nudgeOf(element: HTMLElement): readonly [number, number] {
  if (element.dataset[NUDGED] === undefined || !element.style.translate) return [0, 0];
  const [x = 0, y = 0] = (element.dataset[NUDGED] ?? '').split(' ').map(Number);
  return [Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0];
}

/**
 * 팝업이 화면 밖으로 나간 만큼 안쪽으로 옮긴다(CSS translate). 앞서 옮긴 만큼을 빼서 원래 자리부터 잰다.
 * 화면 안에 있으면 손대지 않는다. 숨은(크기 0) 요소는 건너뛴다. 옮길 거리가 그대로면 style 을 다시 쓰지 않는다
 * (속성 변화를 보는 관찰자가 제 쓰기에 다시 불려 맴돌지 않게).
 */
export function keepInViewport(element: HTMLElement): void {
  const r = element.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return;
  const [px, py] = nudgeOf(element);
  const natural = { left: r.left - px, top: r.top - py, width: r.width, height: r.height };
  const { dx, dy } = nudgeIntoView(natural, { width: window.innerWidth, height: window.innerHeight });
  const x = Math.round(dx);
  const y = Math.round(dy);
  if (x === px && y === py) return;
  if (x === 0 && y === 0) {
    element.style.translate = '';
    delete element.dataset[NUDGED];
    return;
  }
  element.style.translate = `${x}px ${y}px`;
  element.dataset[NUDGED] = `${x} ${y}`;
}

/** 열린 팝업 하나를 열릴 때와 창 크기가 바뀔 때 화면 안에 둔다. */
export function useKeepInViewport(ref: RefObject<HTMLElement | null>, open: boolean): void {
  useLayoutEffect(() => {
    if (!open || !ref.current) return undefined;
    const element = ref.current;
    keepInViewport(element);
    const onResize = (): void => keepInViewport(element);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [ref, open]);
}

/** 문서 안의 떠 있는(absolute·fixed) 팝업을 모두 화면 안에 두고, 그 팝업들을 돌려준다. 글 흐름 안의 목록 상자·메뉴는 건드리지 않는다. */
export function guardPopups(root: ParentNode = document): HTMLElement[] {
  const floating: HTMLElement[] = [];
  for (const element of root.querySelectorAll<HTMLElement>(POPUP_SELECTOR)) {
    const position = getComputedStyle(element).position;
    if (position !== 'absolute' && position !== 'fixed') continue;
    keepInViewport(element);
    floating.push(element);
  }
  return floating;
}

const SCROLL: AddEventListenerOptions = { capture: true, passive: true };
const OWN_ATTRIBUTES: MutationObserverInit = { attributes: true, attributeFilter: ['style', 'class'] };

/**
 * 앱 전체의 안전망: 화면 밖으로 나간 메뉴·팝오버를 안쪽으로 다시 놓는다. 화면마다 따로 만든 메뉴도 닫기 수단(항목·바깥)이 화면 밖에 남지 않는다.
 * 다시 재는 때: 새 팝업이 그려질 때(childList)·창 크기가 바뀔 때. 떠 있는 팝업이 열려 있는 동안에는 더해서
 * 팝업 크기가 바뀔 때(ResizeObserver)·자기 style·class 가 바뀔 때·문서 어디든 스크롤될 때(팝업 안 스크롤은 빼고).
 * 열린 팝업이 없으면 스크롤 리스너·크기 관찰을 걸지 않으니 비용은 DOM 변화 때 querySelectorAll 한 번이다.
 * 프레임을 따로 잡지 않는다(대화 스트리밍의 프레임 셈을 건드리지 않게). 스크롤 이벤트는 브라우저가 프레임에 한 번으로 묶어 보낸다.
 * 앱 뿌리에서 한 번 부른다.
 */
export function usePopupGuard(): void {
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return undefined;
    let open: readonly HTMLElement[] = [];
    let listening = false;
    const remeasure = (): void => { for (const element of open) if (element.isConnected) keepInViewport(element); };
    const onScroll = (event: Event): void => {
      const target = event.target;
      // 팝업 자신(긴 목록)이 스크롤되면 팝업 자리는 그대로다.
      if (target instanceof Node && open.some(element => element.contains(target))) return;
      remeasure();
    };
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(remeasure);
    const own = new MutationObserver(remeasure);
    const track = (found: HTMLElement[]): void => {
      const same = found.length === open.length && found.every((element, i) => element === open[i]);
      if (!same) {
        sizes?.disconnect();
        own.disconnect();
        for (const element of found) {
          sizes?.observe(element);
          own.observe(element, OWN_ATTRIBUTES);
        }
        open = found;
      }
      if (open.length > 0 && !listening) document.addEventListener('scroll', onScroll, SCROLL);
      if (open.length === 0 && listening) document.removeEventListener('scroll', onScroll, SCROLL);
      listening = open.length > 0;
    };
    // MutationObserver 는 한 번의 그리기에서 생긴 변경을 묶어 한 번 부른다.
    const run = (): void => track(guardPopups());
    const observer = new MutationObserver(run);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', run);
    return () => {
      observer.disconnect();
      own.disconnect();
      sizes?.disconnect();
      window.removeEventListener('resize', run);
      document.removeEventListener('scroll', onScroll, SCROLL);
    };
  }, []);
}

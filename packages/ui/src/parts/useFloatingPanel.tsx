import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { t } from '../i18n/index.ts';
import { clampBox, EDGES, MIN_BOX, moveBox, resizeBox, type Box, type Edge, type Size } from './floating.ts';

export interface FloatingOptions {
  readonly open: boolean;
  /** 끌어 옮기기·크기 조정을 켤지. 좁은 화면의 아래 시트처럼 붙어 있는 창은 끈다. */
  readonly enabled?: boolean;
  readonly min?: Size;
}

export interface FloatingPanel {
  /** 옮기고 크기를 바꿀 창 요소. */
  readonly panelRef: RefObject<HTMLDivElement | null>;
  /** 한 번이라도 옮기거나 크기를 바꾸면 고정 자리·크기. 그 전에는 undefined(가운데 정렬은 부모가 한다). */
  readonly style: CSSProperties | undefined;
  /**
   * 제목 줄에 펼친다: 끌어 옮기기, 초점을 둔 뒤 화살표로 옮기기·Shift+화살표로 크기 바꾸기.
   * 켜져 있으면 role="group" 과 역할 설명("옮길 수 있는 제목 줄")을 붙인다. 이름은 부르는 쪽이 aria-labelledby 로 제목을 잇는다.
   */
  readonly handleProps: {
    readonly role: 'group' | undefined;
    readonly 'aria-roledescription': string | undefined;
    readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void;
    readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
    readonly tabIndex: number | undefined;
    readonly 'data-dialog-handle': string | undefined;
    readonly style: CSSProperties | undefined;
  };
  /**
   * 창 가장자리·모서리의 크기 조정 손잡이와, 제목 줄에 마우스를 올리거나 초점을 두면 창 위 가운데에 옅게 보이는 그립.
   * 창(position: relative 또는 fixed) 바로 안, 제목 줄보다 뒤에 둔다(그립은 앞선 제목 줄의 hover·focus 를 따라 보인다).
   */
  readonly resizeHandles: ReactNode;
}

/** 키보드로 한 번에 옮기거나 늘리는 거리(px). */
export const KEY_STEP = 16;

/**
 * 손잡이 두께. 창 테두리 안쪽에 둔다(밖으로 내밀면 창의 scrollWidth 가 늘어 가로 넘침으로 잡힌다).
 * 본문이 창 가장자리까지 스크롤하는 창은 본문을 오른쪽 HANDLE·아래 CORNER 만큼 띄워 스크롤바를 손잡이가 덮지 않게 한다(Dialog·Sheet).
 */
export const HANDLE = 6;
export const CORNER = 12;
const CURSOR: Record<Edge, string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };

function handleStyle(edge: Edge): CSSProperties {
  // 손잡이는 창 본문 뒤에 그려 겹치면 위에 온다(z-index 를 따로 두지 않는다).
  const base: CSSProperties = { position: 'absolute', cursor: CURSOR[edge], touchAction: 'none' };
  if (edge.length === 2) {
    return { ...base, width: CORNER, height: CORNER, [edge.includes('n') ? 'top' : 'bottom']: 0, [edge.includes('w') ? 'left' : 'right']: 0 };
  }
  if (edge === 'n' || edge === 's') return { ...base, left: CORNER / 2, right: CORNER / 2, height: HANDLE, [edge === 'n' ? 'top' : 'bottom']: 0 };
  return { ...base, top: CORNER / 2, bottom: CORNER / 2, width: HANDLE, [edge === 'w' ? 'left' : 'right']: 0 };
}

/**
 * 옮길 수 있다는 표시: 창 위 가운데의 점 여섯 개. 평소에는 숨기고 제목 줄에 마우스를 올리거나 키보드 초점을 두면 옅게(text-3) 보인다.
 * 새 색·그림자 없이 기존 글자색 토큰만 쓴다. 누르기는 아래 제목 줄이 받는다(pointer-events: none).
 */
const GRIP = (
  <span aria-hidden="true" data-dialog-grip=""
    className="pointer-events-none absolute top-1.5 left-1/2 flex -translate-x-1/2 text-text-3 opacity-0 transition-opacity duration-150 motion-reduce:transition-none [[data-dialog-handle]:focus-visible~&]:opacity-100 [[data-dialog-handle]:hover~&]:opacity-100">
    <svg width="16" height="6" viewBox="0 0 16 6" fill="currentColor">
      <circle cx="3" cy="1.5" r="1" /><circle cx="8" cy="1.5" r="1" /><circle cx="13" cy="1.5" r="1" />
      <circle cx="3" cy="4.5" r="1" /><circle cx="8" cy="4.5" r="1" /><circle cx="13" cy="4.5" r="1" />
    </svg>
  </span>
);

const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** 끌기를 시작하지 않는 요소(제목 줄 안의 버튼·입력). */
const INTERACTIVE = 'button, a, input, select, textarea, [contenteditable="true"], [role="button"]';

function viewSize(): Size {
  return { width: window.innerWidth, height: window.innerHeight };
}

function rectOf(element: HTMLElement | null): Box | null {
  if (!element) return null;
  const r = element.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** 누른 채 움직이는 동안 apply 를 부르고, 손을 떼면 멈춘다. */
function follow(event: PointerEvent<HTMLElement>, apply: (dx: number, dy: number) => void): void {
  const x0 = event.clientX;
  const y0 = event.clientY;
  const move = (e: globalThis.PointerEvent): void => apply(e.clientX - x0, e.clientY - y0);
  const stop = (): void => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
}

/**
 * 모달 창을 끌어 옮기고 가장자리·모서리로 크기를 바꾸게 한다. 마우스와 키보드 둘 다.
 * 열릴 때는 가운데(부모의 정렬)에 두고, 옮기거나 크기를 바꾼 뒤에는 그 자리를 지킨다. 창 크기가 바뀌어도 화면 안에 남는다.
 */
export function useFloatingPanel({ open, enabled = true, min = MIN_BOX }: FloatingOptions): FloatingPanel {
  const panelRef = useRef<HTMLDivElement>(null);
  /** 옮긴 자리. sized 는 크기까지 사용자가 정했는지: 옮기기만 했으면 너비·높이는 내용(CSS)이 정한다. */
  const [place, setPlace] = useState<{ box: Box; sized: boolean } | null>(null);
  const minW = min.width;
  const minH = min.height;

  // 닫히면 다음에 열 때 다시 가운데.
  useEffect(() => { if (!open) setPlace(null); }, [open]);

  // 창 크기가 바뀌면 화면 안으로 다시 넣는다. 크기를 정하지 않은 창은 지금 크기로 잰다.
  useEffect(() => {
    if (!open || !enabled) return undefined;
    const onResize = (): void => setPlace(p => {
      if (!p) return p;
      const now = p.sized ? p.box : rectOf(panelRef.current) ?? p.box;
      return { ...p, box: clampBox({ ...now, left: p.box.left, top: p.box.top }, viewSize(), { width: minW, height: minH }) };
    });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open, enabled, minW, minH]);

  const size: Size = { width: minW, height: minH };
  /** 지금 창의 자리와 크기. 크기를 정한 창은 정한 값, 아니면 화면에 그려진 값. */
  const start = (): Box | null => (place?.sized ? place.box : rectOf(panelRef.current) ?? place?.box ?? null);
  const sized = place?.sized ?? false;
  const moveTo = (box: Box): void => setPlace({ box, sized });
  const resizeTo = (box: Box): void => setPlace({ box, sized: true });

  const onPointerDown = (event: PointerEvent<HTMLElement>): void => {
    if (!enabled || event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return;
    const from = start();
    if (!from) return;
    event.preventDefault();
    follow(event, (dx, dy) => moveTo(moveBox(from, dx, dy, viewSize(), size)));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const arrow = ARROWS[event.key];
    if (!enabled || !arrow || event.target !== event.currentTarget || event.altKey || event.metaKey || event.ctrlKey) return;
    const from = start();
    if (!from) return;
    event.preventDefault();
    const [x, y] = arrow;
    if (event.shiftKey) resizeTo(resizeBox(from, 'se', x * KEY_STEP, y * KEY_STEP, viewSize(), size));
    else moveTo(moveBox(from, x * KEY_STEP, y * KEY_STEP, viewSize(), size));
  };

  const startResize = (event: PointerEvent<HTMLElement>, edge: Edge): void => {
    if (event.button !== 0) return;
    const from = start();
    if (!from) return;
    event.preventDefault();
    event.stopPropagation();
    follow(event, (dx, dy) => resizeTo(resizeBox(from, edge, dx, dy, viewSize(), size)));
  };

  const box = place?.box;
  const style: CSSProperties | undefined = box && enabled ? {
    position: 'fixed', left: box.left, top: box.top, right: 'auto', bottom: 'auto', margin: 0, transform: 'none', translate: 'none',
    // 옮기기만 했으면 너비·높이는 그대로 CSS 가 정한다(단계가 바뀌어 내용이 달라지면 크기도 따라간다).
    ...(place?.sized ? { width: box.width, height: box.height, maxWidth: 'none', maxHeight: 'none', minWidth: 0 } : {}),
  } : undefined;

  return {
    panelRef,
    style,
    handleProps: {
      role: enabled ? 'group' : undefined,
      'aria-roledescription': enabled ? t('screenShell.dialogHandle') : undefined,
      onPointerDown,
      onKeyDown,
      tabIndex: enabled ? 0 : undefined,
      'data-dialog-handle': enabled ? '' : undefined,
      style: enabled ? { cursor: 'move', touchAction: 'none', userSelect: 'none' } : undefined,
    },
    resizeHandles: enabled ? <>
      {EDGES.map(edge => (
        <span key={edge} aria-hidden="true" data-resize={edge} style={handleStyle(edge)} onPointerDown={event => startResize(event, edge)} />
      ))}
      {GRIP}
    </> : null,
  };
}

/** 화면 위 창의 자리와 크기(px, 뷰포트 기준). */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** 크기 조정 손잡이가 붙는 변·모서리. */
export type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const EDGES: readonly Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** 창과 화면 가장자리 사이에 늘 남기는 거리. */
export const VIEW_MARGIN = 8;

/** 창의 최소 크기 기본값. 제목 줄과 닫기 버튼, 본문 몇 줄이 보이는 크기. */
export const MIN_BOX: Size = { width: 280, height: 160 };

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

/** 화면이 최소 크기보다 작으면 화면에 맞춘 최소 크기. */
function fitMin(min: Size, view: Size, margin: number): Size {
  return {
    width: Math.max(0, Math.min(min.width, view.width - margin * 2)),
    height: Math.max(0, Math.min(min.height, view.height - margin * 2)),
  };
}

/** 창이 화면 안에 다 보이게 크기를 줄이고 자리를 옮긴다. 최소 크기보다 작아지지 않는다(화면이 더 작으면 화면에 맞춘다). */
export function clampBox(box: Box, view: Size, min: Size = MIN_BOX, margin = VIEW_MARGIN): Box {
  const low = fitMin(min, view, margin);
  const width = clamp(box.width, low.width, view.width - margin * 2);
  const height = clamp(box.height, low.height, view.height - margin * 2);
  return {
    width,
    height,
    left: clamp(box.left, margin, view.width - width - margin),
    top: clamp(box.top, margin, view.height - height - margin),
  };
}

/** 창을 dx·dy 만큼 옮긴다. 화면 밖으로는 나가지 않는다. */
export function moveBox(box: Box, dx: number, dy: number, view: Size, min: Size = MIN_BOX, margin = VIEW_MARGIN): Box {
  return clampBox({ ...box, left: box.left + dx, top: box.top + dy }, view, min, margin);
}

/** 한 변(또는 모서리)을 dx·dy 만큼 끌어 크기를 바꾼다. 반대쪽 변은 그 자리에 둔다. 최소 크기와 화면 가장자리에서 멈춘다. */
export function resizeBox(start: Box, edge: Edge, dx: number, dy: number, view: Size, min: Size = MIN_BOX, margin = VIEW_MARGIN): Box {
  const low = fitMin(min, view, margin);
  let { left, top } = start;
  let right = start.left + start.width;
  let bottom = start.top + start.height;
  if (edge.includes('e')) right = clamp(right + dx, left + low.width, view.width - margin);
  if (edge.includes('w')) left = clamp(left + dx, margin, right - low.width);
  if (edge.includes('s')) bottom = clamp(bottom + dy, top + low.height, view.height - margin);
  if (edge.includes('n')) top = clamp(top + dy, margin, bottom - low.height);
  return clampBox({ left, top, width: right - left, height: bottom - top }, view, min, margin);
}

/**
 * 트리거에 붙는 팝업(메뉴·팝오버)이 화면 밖으로 나간 만큼 안쪽으로 옮길 거리.
 * 팝업이 화면보다 크면 왼쪽·위 끝을 맞춘다(닫기·첫 항목이 보이게).
 */
export function nudgeIntoView(rect: Box, view: Size, margin = VIEW_MARGIN): { dx: number; dy: number } {
  const axis = (start: number, length: number, room: number): number => {
    if (start < margin || length > room - margin * 2) return margin - start;
    const end = start + length;
    return end > room - margin ? room - margin - end : 0;
  };
  return { dx: axis(rect.left, rect.width, view.width), dy: axis(rect.top, rect.height, view.height) };
}

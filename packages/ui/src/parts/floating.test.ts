import { describe, expect, test } from 'vitest';
import { clampBox, moveBox, nudgeIntoView, resizeBox, VIEW_MARGIN } from './floating.ts';

const VIEW = { width: 1440, height: 900 };
const MIN = { width: 280, height: 160 };
const BOX = { left: 510, top: 300, width: 420, height: 300 };

describe('floating window math', () => {
  test('moving stops at every edge of the screen', () => {
    expect(moveBox(BOX, -5000, -5000, VIEW, MIN)).toEqual({ ...BOX, left: VIEW_MARGIN, top: VIEW_MARGIN });
    expect(moveBox(BOX, 5000, 5000, VIEW, MIN)).toEqual({ ...BOX, left: VIEW.width - BOX.width - VIEW_MARGIN, top: VIEW.height - BOX.height - VIEW_MARGIN });
    expect(moveBox(BOX, 40, -20, VIEW, MIN)).toEqual({ ...BOX, left: 550, top: 280 });
  });

  test('resizing keeps the opposite edge and stops at the minimum and the screen', () => {
    // 오른쪽 아래 모서리를 줄이면 최소 크기에서 멈춘다.
    expect(resizeBox(BOX, 'se', -1000, -1000, VIEW, MIN)).toEqual({ ...BOX, width: MIN.width, height: MIN.height });
    // 왼쪽 위 모서리를 줄이면 오른쪽·아래 변은 그 자리에 있다.
    const shrunk = resizeBox(BOX, 'nw', 1000, 1000, VIEW, MIN);
    expect(shrunk.left + shrunk.width).toBe(BOX.left + BOX.width);
    expect(shrunk.top + shrunk.height).toBe(BOX.top + BOX.height);
    expect(shrunk.width).toBe(MIN.width);
    // 늘리면 화면 가장자리에서 멈춘다(최대 크기).
    const grown = resizeBox(BOX, 'e', 5000, 0, VIEW, MIN);
    expect(grown.left + grown.width).toBe(VIEW.width - VIEW_MARGIN);
    expect(resizeBox(BOX, 'n', 0, -5000, VIEW, MIN).top).toBe(VIEW_MARGIN);
  });

  test('a smaller screen pulls the window back inside and shrinks it to fit', () => {
    const moved = { left: 1000, top: 600, width: 420, height: 280 };
    expect(clampBox(moved, { width: 800, height: 600 }, MIN)).toEqual({ left: 372, top: 312, width: 420, height: 280 });
    const tiny = clampBox(moved, { width: 300, height: 200 }, MIN);
    expect(tiny).toEqual({ left: VIEW_MARGIN, top: VIEW_MARGIN, width: 284, height: 184 });
  });

  test('a popup sticking out of the screen is nudged back in', () => {
    expect(nudgeIntoView({ left: 1300, top: 100, width: 288, height: 200 }, VIEW)).toEqual({ dx: 1440 - 8 - 1588, dy: 0 });
    expect(nudgeIntoView({ left: -40, top: 860, width: 200, height: 120 }, VIEW)).toEqual({ dx: 48, dy: 900 - 8 - 980 });
    expect(nudgeIntoView({ left: 100, top: 100, width: 200, height: 120 }, VIEW)).toEqual({ dx: 0, dy: 0 });
    // 화면보다 큰 팝업은 왼쪽·위 끝을 맞춘다.
    expect(nudgeIntoView({ left: 300, top: 50, width: 2000, height: 100 }, VIEW)).toEqual({ dx: -292, dy: 0 });
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Dialog } from './Dialog.tsx';
import { MIN_BOX, VIEW_MARGIN } from './floating.ts';
import { Popover } from './Popover.tsx';
import { Sheet } from './Sheet.tsx';
import { KEY_STEP } from './useFloatingPanel.tsx';

// 모달·팝업 기본 동작(T-20261210-53da): 가운데, X·Esc 닫기, 끌어 옮기기(화면 안 가둠), 크기 조정(최소·최대), 창 크기 변경 뒤 화면 안.
const VIEW = { width: 1440, height: 900 };

// jsdom 에는 PointerEvent 가 없어 fireEvent.pointer* 가 좌표 없는 Event 를 만든다. 마우스 이벤트로 대신한다.
if (typeof window.PointerEvent === 'undefined') {
  class TestPointerEvent extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; }
  }
  Reflect.set(window, 'PointerEvent', TestPointerEvent);
}
/** 가운데 뜬 창의 자리(jsdom 은 배치를 계산하지 않아 getBoundingClientRect 로 준다). */
const CENTER = { left: 510, top: 300, width: 420, height: 300 };

function setView(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
}

function rectFrom(box: { left: number; top: number; width: number; height: number }): DOMRect {
  return { ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height, toJSON: () => box } as DOMRect;
}

/** 창이 옮겨졌으면 그 자리(inline style), 아니면 가운데 자리를 돌려준다. */
function placeOf(element: HTMLElement): { left: number; top: number; width: number; height: number } {
  const s = element.style;
  if (!s.left) return CENTER;
  // 옮기기만 한 창은 너비·높이를 정하지 않는다(CSS 가 정한 가운데 창 크기 그대로).
  return { left: parseFloat(s.left), top: parseFloat(s.top), width: s.width ? parseFloat(s.width) : CENTER.width, height: s.height ? parseFloat(s.height) : CENTER.height };
}

beforeEach(() => {
  setView(VIEW.width, VIEW.height);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return rectFrom(this.getAttribute('role') === 'dialog' ? placeOf(this) : { left: 0, top: 0, width: 0, height: 0 });
  });
});
afterEach(() => vi.restoreAllMocks());

function drag(from: HTMLElement, dx: number, dy: number): void {
  fireEvent.pointerDown(from, { button: 0, clientX: 600, clientY: 320 });
  fireEvent.pointerMove(window, { clientX: 600 + dx, clientY: 320 + dy });
  fireEvent.pointerUp(window, { clientX: 600 + dx, clientY: 320 + dy });
}

function titleBar(dialog: HTMLElement): HTMLElement {
  const bar = dialog.querySelector<HTMLElement>('[data-dialog-handle]');
  if (!bar) throw new Error('no title bar');
  return bar;
}

describe('Dialog defaults', () => {
  test('opens centered with no fixed position, a top-right X named 닫기, and a move hint on the title bar', () => {
    render(<Dialog open title="설정" onClose={() => undefined}>본문</Dialog>);
    const dialog = screen.getByRole('dialog', { name: '설정' });
    // 가운데 정렬은 부모 grid(place-items-center)가 한다. 아직 옮기지 않았으면 고정 자리가 없다.
    expect(dialog.parentElement?.className).toContain('place-items-center');
    expect(dialog.style.left).toBe('');
    const bar = titleBar(dialog);
    const close = screen.getAllByRole('button', { name: '닫기' }).find(b => bar.contains(b));
    expect(close).toBeDefined();
    expect(bar).toHaveAccessibleDescription(/화살표/);
    expect(dialog.querySelectorAll('[data-resize]')).toHaveLength(8);
  });

  test('X and Escape both close', async () => {
    const onClose = vi.fn();
    render(<Dialog open title="설정" onClose={onClose}><input aria-label="이름" /></Dialog>);
    expect(screen.getByRole('textbox', { name: '이름' })).toHaveFocus();
    const bar = titleBar(screen.getByRole('dialog'));
    await userEvent.click(screen.getAllByRole('button', { name: '닫기' }).find(b => bar.contains(b)) as HTMLElement);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('dragging the title bar moves the window and keeps it inside the screen', () => {
    render(<Dialog open title="설정" onClose={() => undefined}>본문</Dialog>);
    const dialog = screen.getByRole('dialog');
    drag(titleBar(dialog), 100, -50);
    expect(placeOf(dialog)).toEqual({ ...CENTER, left: 610, top: 250 });
    expect(dialog.style.position).toBe('fixed');
    // 옮기기만 했으면 크기는 고정하지 않는다(내용이 바뀌면 CSS 크기를 따른다).
    expect(dialog.style.width).toBe('');
    expect(dialog.style.height).toBe('');
    drag(titleBar(dialog), -5000, 5000);
    expect(placeOf(dialog)).toEqual({ ...CENTER, left: VIEW_MARGIN, top: VIEW.height - CENTER.height - VIEW_MARGIN });
  });

  test('dragging from the close button does not move the window', () => {
    render(<Dialog open title="설정" onClose={() => undefined}>본문</Dialog>);
    const dialog = screen.getByRole('dialog');
    const close = titleBar(dialog).querySelector('button') as HTMLElement;
    drag(close, 100, 100);
    expect(dialog.style.left).toBe('');
  });

  test('edges resize between the minimum size and the screen', () => {
    render(<Dialog open title="설정" onClose={() => undefined}>본문</Dialog>);
    const dialog = screen.getByRole('dialog');
    const corner = dialog.querySelector('[data-resize="se"]') as HTMLElement;
    drag(corner, -2000, -2000);
    expect(placeOf(dialog)).toEqual({ left: CENTER.left, top: CENTER.top, width: MIN_BOX.width, height: MIN_BOX.height });
    drag(corner, 5000, 5000);
    const grown = placeOf(dialog);
    expect(grown.left + grown.width).toBe(VIEW.width - VIEW_MARGIN);
    expect(grown.top + grown.height).toBe(VIEW.height - VIEW_MARGIN);
    const west = dialog.querySelector('[data-resize="w"]') as HTMLElement;
    drag(west, -5000, 0);
    expect(placeOf(dialog).left).toBe(VIEW_MARGIN);
  });

  test('the keyboard moves (arrows) and resizes (Shift+arrows) from the focused title bar', async () => {
    render(<Dialog open title="설정" onClose={() => undefined}>본문</Dialog>);
    const dialog = screen.getByRole('dialog');
    titleBar(dialog).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowDown}');
    expect(placeOf(dialog)).toEqual({ ...CENTER, left: CENTER.left + KEY_STEP, top: CENTER.top + KEY_STEP });
    await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    expect(placeOf(dialog).width).toBe(CENTER.width - KEY_STEP);
  });

  test('after the window gets smaller a moved dialog is pulled back inside', () => {
    render(<Dialog open title="설정" onClose={() => undefined}>본문</Dialog>);
    const dialog = screen.getByRole('dialog');
    drag(titleBar(dialog), 400, 300);
    expect(placeOf(dialog)).toEqual({ ...CENTER, left: 910, top: 592 });
    act(() => { setView(800, 600); window.dispatchEvent(new Event('resize')); });
    const box = placeOf(dialog);
    expect(box.left + box.width).toBeLessThanOrEqual(800 - VIEW_MARGIN);
    expect(box.top + box.height).toBeLessThanOrEqual(600 - VIEW_MARGIN);
  });

  test('reopening puts the dialog back in the center', async () => {
    function Harness() {
      const [open, setOpen] = useState(true);
      return <><button type="button" onClick={() => setOpen(true)}>열기</button><Dialog open={open} title="설정" onClose={() => setOpen(false)}>본문</Dialog></>;
    }
    render(<Harness />);
    drag(titleBar(screen.getByRole('dialog')), 100, 100);
    expect(screen.getByRole('dialog').style.left).not.toBe('');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: '열기' }));
    expect(screen.getByRole('dialog').style.left).toBe('');
  });

  test('Escape closes only the top dialog when two are stacked', async () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(<><Sheet open title="바깥" onClose={outer}>바깥 본문</Sheet><Dialog open title="안쪽" onClose={inner}>안쪽 본문</Dialog></>);
    await userEvent.keyboard('{Escape}');
    expect(inner).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();
  });

  test('Tab stays inside the dialog', async () => {
    render(<><button type="button">뒤</button><Dialog open title="설정" onClose={() => undefined} actions={<button type="button">저장</button>} /></>);
    const dialog = screen.getByRole('dialog');
    for (let i = 0; i < 5; i += 1) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
  });
});

describe('Sheet defaults', () => {
  test('opens in the center by default with a top-right X, and keeps focus inside', async () => {
    const onClose = vi.fn();
    render(<><button type="button">뒤</button><Sheet open title="충전" onClose={onClose}><button type="button">결제</button></Sheet></>);
    const sheet = screen.getByRole('dialog', { name: '충전' });
    expect(sheet).toHaveAttribute('data-placement', 'center');
    expect(sheet).toHaveFocus();
    await userEvent.tab();
    await userEvent.tab();
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
    await userEvent.click(screen.getAllByRole('button', { name: '닫기' }).find(b => sheet.contains(b)) as HTMLElement);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('Sheet first focus', () => {
  test('a sheet that pops up by itself focuses the window, not a toggle or a text field; Tab then enters it', async () => {
    const remember = vi.fn();
    render(<><input aria-label="대화 입력" defaultValue="치던 글" /><Sheet open title="도구 승인" onClose={() => undefined}>
      <label><input type="checkbox" aria-label="이번 실행에서 기억" onChange={remember} /></label>
      <input aria-label="메모" />
      <button type="button">허용</button>
    </Sheet></>);
    const sheet = screen.getByRole('dialog', { name: '도구 승인' });
    expect(sheet).toHaveFocus();
    // 치던 스페이스가 토글을 바꾸지 않는다.
    await userEvent.keyboard(' ');
    expect(remember).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: '메모' })).not.toHaveFocus();
    await userEvent.tab();
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
    expect(document.activeElement).not.toBe(sheet);
  });
});

describe('Popover defaults', () => {
  test('a popover sticking out of the right edge is moved back inside', () => {
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      return rectFrom(this.getAttribute('role') === 'dialog' ? { left: 1300, top: 40, width: 288, height: 120 } : { left: 0, top: 0, width: 0, height: 0 });
    });
    render(<div className="relative"><Popover open label="모델" onClose={() => undefined}>항목</Popover></div>);
    expect(screen.getByRole('dialog', { name: '모델' }).style.translate).toBe(`${VIEW.width - VIEW_MARGIN - 1588}px 0px`);
  });
});

import { fireEvent, render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { EMPTY_LAYOUT, parseLayoutState, type LayoutState } from '../state/layout.ts';
import { CanvasBoard, type CanvasItem } from './CanvasBoard.tsx';

// jsdom has no PointerEvent, so pointer coordinates would be dropped; a MouseEvent subclass keeps clientX/clientY.
if (typeof window.PointerEvent === 'undefined') {
  class TestPointerEvent extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 0; }
  }
  Object.assign(window, { PointerEvent: TestPointerEvent });
}

const ITEMS: CanvasItem[] = [
  { id: 't1', kind: 'tile', label: 'Tile one', src: 'a.png', x: 40, y: 60, w: 120, h: 90 },
  { id: 'f1', kind: 'frame', label: 'Frame one', x: 20, y: 20, w: 300, h: 200 },
];
const item = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>('[data-canvas-item="' + id + '"]')!;

test('renders frames behind tiles with the selector names and saved offsets', () => {
  const layout: LayoutState = { ...EMPTY_LAYOUT, tiles: { t1: { dx: 10, dy: -5 } } };
  const { container } = render(<CanvasBoard items={ITEMS} layout={layout} onLayout={vi.fn()} />);
  const order = [...container.querySelectorAll<HTMLElement>('[data-canvas-item]')].map(el => el.dataset.studio);
  expect(order).toEqual(['canvas-frame', 'canvas-tile']);
  expect(item(container, 't1').style.translate).toBe('10px -5px');
  expect(item(container, 'f1').style.translate).toBe('0px 0px');
});

test('dragging a tile follows the pointer and saves the offset once, on release', () => {
  const onLayout = vi.fn();
  const layout: LayoutState = { ...EMPTY_LAYOUT, tiles: { t1: { dx: 10, dy: 0 } } };
  const { container } = render(<CanvasBoard items={ITEMS} layout={layout} onLayout={onLayout} />);
  const tile = item(container, 't1');
  fireEvent.pointerDown(tile, { clientX: 100, clientY: 100, pointerId: 1 });
  fireEvent.pointerMove(tile, { clientX: 130, clientY: 80, pointerId: 1 });
  expect(tile.style.translate).toBe('40px -20px');
  expect(tile).toHaveAttribute('data-sel');
  expect(onLayout).not.toHaveBeenCalled();
  fireEvent.pointerUp(tile, { clientX: 130, clientY: 80, pointerId: 1 });
  expect(onLayout).toHaveBeenCalledTimes(1);
  const next = onLayout.mock.calls[0]![0] as LayoutState;
  expect(next.tiles.t1).toEqual({ dx: 40, dy: -20 });
  // The saved shape survives the work state file round trip and stays out of nodes.
  expect(parseLayoutState(JSON.parse(JSON.stringify(next))).tiles.t1).toEqual({ dx: 40, dy: -20 });
  expect(next.nodes).toEqual({});
});

test('a frame drags too; a click without movement saves nothing', () => {
  const onLayout = vi.fn();
  const { container } = render(<CanvasBoard items={ITEMS} layout={EMPTY_LAYOUT} onLayout={onLayout} />);
  const frame = item(container, 'f1');
  fireEvent.pointerDown(frame, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.pointerUp(frame, { clientX: 5, clientY: 5, pointerId: 1 });
  expect(onLayout).not.toHaveBeenCalled();
  fireEvent.pointerDown(frame, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.pointerUp(frame, { clientX: 25, clientY: 45, pointerId: 1 });
  expect((onLayout.mock.calls[0]![0] as LayoutState).tiles.f1).toEqual({ dx: 20, dy: 40 });
});

test('arrow keys nudge the focused item', () => {
  const onLayout = vi.fn();
  const { container } = render(<CanvasBoard items={ITEMS} layout={EMPTY_LAYOUT} onLayout={onLayout} />);
  fireEvent.keyDown(item(container, 't1'), { key: 'ArrowRight' });
  expect((onLayout.mock.calls[0]![0] as LayoutState).tiles.t1).toEqual({ dx: 8, dy: 0 });
  fireEvent.keyDown(item(container, 't1'), { key: 'a' });
  expect(onLayout).toHaveBeenCalledTimes(1);
});


test('the tools add an asset, switch to the hand, zoom by wheel and reset; a selected tile shows its form', () => {
  const onAddAsset = vi.fn();
  const { container, getByText } = render(<CanvasBoard items={ITEMS} layout={EMPTY_LAYOUT} onLayout={vi.fn()} onAddAsset={onAddAsset}
    form={i => <p>form of {i.label}</p>} />);
  const sel = (name: string) => container.querySelector<HTMLElement>('[data-studio="' + name + '"]')!;
  fireEvent.click(sel('canvas-add-asset'));
  expect(onAddAsset).toHaveBeenCalledOnce();
  expect(container.querySelector('[data-canvas-form]')).toBeNull();
  fireEvent.pointerDown(item(container, 't1'), { clientX: 10, clientY: 10, pointerId: 1 });
  fireEvent.pointerUp(item(container, 't1'), { clientX: 10, clientY: 10, pointerId: 1 });
  expect(getByText('form of Tile one')).toBeInTheDocument();
  const board = sel('canvas');
  fireEvent.wheel(board, { deltaY: -400 });
  expect(sel('canvas-zoom').textContent).not.toContain('100');
  fireEvent.click(sel('canvas-hand'));
  expect(board).toHaveAttribute('data-tool', 'hand');
  fireEvent.pointerDown(item(container, 'f1'), { clientX: 0, clientY: 0, pointerId: 2 });
  fireEvent.pointerMove(item(container, 'f1'), { clientX: 30, clientY: 20, pointerId: 2 });
  fireEvent.pointerUp(item(container, 'f1'), { clientX: 30, clientY: 20, pointerId: 2 });
  expect(sel('canvas-layer').style.transform).toContain('translate(30px, 20px)');
  fireEvent.click(sel('canvas-zoom'));
  expect(sel('canvas-layer').style.transform).toBe('translate(0px, 0px) scale(1)');
});

test('the canvas prompt draws on send, shows a drawing status while busy and the provider reason on failure', async () => {
  const { CanvasPrompt } = await import('./CanvasPrompt.tsx');
  const onSend = vi.fn();
  const { container, rerender } = render(<CanvasPrompt text="Rain at the door" chips={['1:1']} onSend={onSend} />);
  fireEvent.click(container.querySelector('[data-studio="canvas-prompt-send"]')!);
  expect(onSend).toHaveBeenCalledWith('Rain at the door');
  rerender(<CanvasPrompt text="Rain at the door" chips={['1:1']} onSend={onSend} busy />);
  expect(container.querySelector('[data-studio="canvas-prompt-busy"]')).not.toBeNull();
  expect(container.querySelector('[data-studio="canvas-prompt-send"]')).toBeDisabled();
  rerender(<CanvasPrompt text="Rain at the door" chips={['1:1']} onSend={onSend} error="no image tool" />);
  expect(container.querySelector('[data-studio="canvas-prompt-error"]')).toHaveTextContent('no image tool');
});

test('the canvas prompt offers an upload only when the work takes files, and hands the picked file over', async () => {
  const { CanvasPrompt } = await import('./CanvasPrompt.tsx');
  const none = render(<CanvasPrompt text="x" chips={[]} onSend={vi.fn()} />);
  expect(none.container.querySelector('[data-studio="canvas-prompt-upload"]')).toBeNull();
  none.unmount();
  const onUpload = vi.fn();
  const { container, rerender } = render(<CanvasPrompt text="x" chips={[]} onSend={vi.fn()} onUpload={onUpload} />);
  const input = container.querySelector<HTMLInputElement>('[data-studio="canvas-prompt-file"]')!;
  expect(input.accept).toBe('image/png,image/jpeg,image/webp');
  const file = new File(['a'], 'a.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [file] } });
  expect(onUpload).toHaveBeenCalledWith(file);
  rerender(<CanvasPrompt text="x" chips={[]} onSend={vi.fn()} onUpload={onUpload} busy />);
  expect(container.querySelector('[data-studio="canvas-prompt-upload"]')).toBeDisabled();
});

test('a music track draws its waveform from the decoded audio file, and no file shows the empty state', async () => {
  const { peaks, Waveform } = await import('./Waveform.tsx');
  expect(peaks([0, 0.5, -1, 0.25], 2)).toEqual([0.5, 1]);
  expect(peaks([0, 0, 0, 0], 2)).toEqual([0, 0]);
  const empty = render(<Waveform />);
  expect(empty.container.querySelector('[data-studio="canvas-wave"]')).toHaveAttribute('data-state', 'empty');
  const samples = new Float32Array(96).map((_, i) => Math.sin(i / 4));
  const fetchMock = vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(8) }));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('AudioContext', class { decodeAudioData = async () => ({ getChannelData: () => samples }); close = async () => undefined; });
  try {
    const ready = render(<Waveform src="oc-pack://shop/audio/rain.mp3" />);
    await vi.waitFor(() => expect(ready.container.querySelector('[data-studio="canvas-wave"]')).toHaveAttribute('data-state', 'ready'));
    expect(fetchMock).toHaveBeenCalledWith('oc-pack://shop/audio/rain.mp3');
    expect(ready.container.querySelectorAll('rect')).toHaveLength(48);
  } finally { vi.unstubAllGlobals(); }
});

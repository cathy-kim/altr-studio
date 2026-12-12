import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import type { FlowGraph, FlowNode } from '../state/flow-graph.ts';
import { EMPTY_LAYOUT, ZOOM_MAX, defaultPositions, type LayoutState } from '../state/layout.ts';
import { FlowBoard, type FlowBoardProps } from './FlowBoard.tsx';
import { FlowTools } from './FlowTools.tsx';

afterEach(() => { setLocale('ko'); });

const graph: FlowGraph = {
  kind: 'story',
  nodes: [
    { id: 'cast:a', kind: 'cast', title: 'Ann', ref: { type: 'character', id: 'a' } },
    { id: 'ep:1', kind: 'episode', title: 'Rain', ref: { type: 'episode', id: '1' } },
    { id: 'ep:2', kind: 'episode', title: 'Inside', ref: { type: 'episode', id: '2' } },
    { id: 'var:v', kind: 'variable', title: 'Trust', ref: { type: 'variable', id: 'v' } },
    { id: 'ep:end', kind: 'ending', title: 'Regular', ref: { type: 'episode', id: 'end' } },
  ],
  edges: [{ from: 'cast:a', to: 'ep:1', dashed: true }, { from: 'ep:1', to: 'ep:2' }, { from: 'ep:2', to: 'ep:end' }, { from: 'var:v', to: 'ep:end', dashed: true }],
};

const sel = (root: HTMLElement, name: string) => root.querySelector<HTMLElement>('[data-studio="' + name + '"]');
const node = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>('[data-studio="node"][data-node="' + id + '"]')!;
/** jsdom's PointerEvent drops clientX, so pointer events go out as mouse events with the pointer event names React listens to. */
function point(el: Element, type: 'down' | 'move' | 'up', x: number, y: number) {
  fireEvent(el, new MouseEvent('pointer' + type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
}
const placeOf = (el: HTMLElement) => ({ x: parseFloat(el.style.left), y: parseFloat(el.style.top) });

type Harness = Omit<FlowBoardProps, 'layout' | 'onLayout'> & { readonly initial?: LayoutState; readonly spy?: (l: LayoutState) => void };

/** Owns the layout and the graph the way the Studio screen does, with the strip tools beside the board. */
function Board({ initial = EMPTY_LAYOUT, spy, graph: start, onAppend, ...rest }: Harness) {
  const [layout, setLayout] = useState(initial);
  const [g, setG] = useState(start);
  const [selected, setSelected] = useState<string | null>(null);
  const update = (next: LayoutState) => { spy?.(next); setLayout(next); };
  const append = onAppend ? async (from: FlowNode) => {
    const id = await onAppend(from);
    if (id) setG(prev => ({ ...prev, nodes: [...prev.nodes, { id, kind: 'episode', title: 'New', ref: { type: 'episode', id } }], edges: [...prev.edges, { from: from.id, to: id }] }));
    return id;
  } : undefined;
  return <>
    <FlowTools layout={layout} onLayout={update} />
    <FlowBoard {...rest} graph={g} layout={layout} onLayout={update} selected={selected} onSelect={setSelected} onAppend={append} />
  </>;
}

test('nodes sit at their default places with kind labels, and edges join them', () => {
  setLocale('en');
  const { container } = render(<Board graph={graph} look={n => (n.kind === 'episode' ? { image: 'img://' + n.id, sub: 'note ' + n.title } : {})} />);
  const pos = defaultPositions(graph);
  for (const n of graph.nodes) expect(placeOf(node(container, n.id))).toEqual(pos[n.id]);
  expect(node(container, 'ep:2')).toHaveTextContent('Episode 2');
  expect(node(container, 'ep:2')).toHaveTextContent('note Inside');
  expect(node(container, 'ep:2').querySelector('img')).toHaveAttribute('src', 'img://ep:2');
  expect(node(container, 'var:v')).toHaveAttribute('data-plain');
  expect(container.querySelectorAll('[data-edge]')).toHaveLength(4);
  expect(sel(container, 'zoom')).toHaveTextContent('100%');
  assertNoHangul(container, 'en');
});

test('dragging a node moves it and saves the place once, on release; a click without moving selects it', () => {
  const spy = vi.fn();
  const { container } = render(<Board graph={graph} spy={spy} />);
  const ep = node(container, 'ep:1');
  const from = placeOf(ep);
  point(ep, 'down', 100, 100);
  point(ep, 'move', 140, 160);
  expect(placeOf(node(container, 'ep:1'))).toEqual({ x: from.x + 40, y: from.y + 60 });
  expect(spy).not.toHaveBeenCalled();
  point(ep, 'up', 140, 160);
  expect(spy).toHaveBeenCalledOnce();
  expect(spy.mock.calls[0]?.[0].nodes['ep:1']).toEqual({ x: from.x + 40, y: from.y + 60 });
  expect(node(container, 'ep:1')).not.toHaveAttribute('data-sel');

  point(node(container, 'ep:2'), 'down', 5, 5);
  point(node(container, 'ep:2'), 'move', 6, 7);
  point(node(container, 'ep:2'), 'up', 6, 7);
  expect(node(container, 'ep:2')).toHaveAttribute('data-sel');
  expect(spy).toHaveBeenCalledOnce();
});

test('a node someone else is editing cannot be dragged (release selects it) and loses only its own append button', () => {
  const spy = vi.fn();
  const peers = new Map([['ep:1', { name: 'Jieun', editing: true }]]);
  const { container } = render(<Board graph={graph} spy={spy} peers={peers} onAppend={async () => undefined} />);
  const ep = node(container, 'ep:1');
  const from = placeOf(ep);
  point(ep, 'down', 100, 100);
  point(ep, 'move', 140, 160);
  expect(placeOf(node(container, 'ep:1'))).toEqual(from);
  point(ep, 'up', 140, 160);
  expect(spy).not.toHaveBeenCalled();
  expect(node(container, 'ep:1')).toHaveAttribute('data-sel');
  expect(node(container, 'ep:1').querySelector('[data-studio="node-add"]')).toBeNull();
  expect(node(container, 'ep:2').querySelector('[data-studio="node-add"]')).not.toBeNull();
});

test('dragging the empty board pans it; a click on the empty board clears the selection', () => {
  const spy = vi.fn();
  const { container } = render(<Board graph={graph} spy={spy} />);
  const board = sel(container, 'flow')!;
  point(board, 'down', 300, 300);
  point(board, 'move', 250, 330);
  expect(sel(container, 'pan')!.style.transform).toBe('translate(-50px, 30px) scale(1)');
  point(board, 'up', 250, 330);
  expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ view: { zoom: 1, pan: { x: -50, y: 30 } } }));

  fireEvent.keyDown(node(container, 'ep:1').querySelector('[role=button]')!, { key: 'Enter' });
  expect(node(container, 'ep:1')).toHaveAttribute('data-sel');
  point(board, 'down', 10, 10);
  point(board, 'up', 10, 10);
  expect(node(container, 'ep:1')).not.toHaveAttribute('data-sel');
});

test('the wheel zooms up to 160% and the zoom label shows it; clicking the label returns to 100% and the origin', () => {
  const { container } = render(<Board graph={graph} initial={{ ...EMPTY_LAYOUT, view: { zoom: 1, pan: { x: -20, y: 10 } } }} />);
  const board = sel(container, 'flow')!;
  fireEvent.wheel(board, { deltaY: -100 });
  expect(sel(container, 'zoom')).toHaveTextContent('115%');
  for (let i = 0; i < 10; i += 1) fireEvent.wheel(board, { deltaY: -400 });
  expect(sel(container, 'zoom')).toHaveTextContent(Math.round(ZOOM_MAX * 100) + '%');
  expect(sel(container, 'pan')!.style.transform).toBe('translate(-20px, 10px) scale(' + ZOOM_MAX + ')');
  fireEvent.click(sel(container, 'zoom')!);
  expect(sel(container, 'zoom')).toHaveTextContent('100%');
  expect(sel(container, 'pan')!.style.transform).toBe('translate(0px, 0px) scale(1)');
});

test('auto layout puts dragged nodes back in their first places and keeps the view', async () => {
  const pos = defaultPositions(graph);
  const moved: LayoutState = { nodes: { 'ep:1': { x: 900, y: 700 } }, tiles: {}, view: { zoom: 1.2, pan: { x: 5, y: 6 } } };
  const { container } = render(<Board graph={graph} initial={moved} />);
  expect(placeOf(node(container, 'ep:1'))).toEqual({ x: 900, y: 700 });
  await userEvent.click(sel(container, 'auto-layout')!);
  expect(placeOf(node(container, 'ep:1'))).toEqual(pos['ep:1']);
  expect(sel(container, 'zoom')).toHaveTextContent('120%');
});

test('the + at a node end appends the next episode next to it and selects it; variables have no +', async () => {
  setLocale('en');
  const onAppend = vi.fn(async () => 'ep:new');
  const { container } = render(<Board graph={graph} onAppend={onAppend} />);
  expect(node(container, 'var:v').querySelector('[data-studio="node-add"]')).toBeNull();
  const add = node(container, 'ep:end').querySelector<HTMLElement>('[data-studio="node-add"]')!;
  expect(add).toHaveAttribute('data-end');
  expect(node(container, 'ep:1').querySelector('[data-studio="node-add"]')).not.toHaveAttribute('data-end');
  expect(add).toHaveAccessibleName('Add after this');
  await userEvent.click(add);
  await waitFor(() => expect(container.querySelector('[data-node="ep:new"]')).not.toBeNull());
  expect(onAppend).toHaveBeenCalledWith(graph.nodes[4]);
  const fresh = node(container, 'ep:new');
  const end = placeOf(node(container, 'ep:end'));
  expect(placeOf(fresh)).toEqual({ x: end.x + 196, y: end.y });
  expect(fresh).toHaveAttribute('data-sel');
  expect(fresh).toHaveTextContent('Episode 3');
  expect(placeOf(node(container, 'ep:end'))).toEqual(end);
  expect(end).toEqual(defaultPositions(graph)['ep:end']);
  expect(container.querySelector('[data-edge="ep:end>ep:new"]')).not.toBeNull();
});

test('the + does nothing to the layout when no node was added, and pressing it never starts a drag', async () => {
  const spy = vi.fn();
  const { container } = render(<Board graph={graph} spy={spy} onAppend={() => undefined} />);
  const add = node(container, 'ep:1').querySelector<HTMLElement>('[data-studio="node-add"]')!;
  point(add, 'down', 0, 0);
  point(add, 'move', 80, 80);
  point(add, 'up', 80, 80);
  await userEvent.click(add);
  expect(spy).not.toHaveBeenCalled();
});

test('the form opens under the selected node and pressing inside it neither drags nor deselects', () => {
  const { container } = render(<Board graph={graph} form={<p>form body</p>} />);
  expect(screen.queryByText('form body')).toBeNull();
  fireEvent.keyDown(node(container, 'ep:2').querySelector('[role=button]')!, { key: ' ' });
  const form = screen.getByText('form body').parentElement!;
  const at = placeOf(node(container, 'ep:2'));
  expect(placeOf(form)).toEqual({ x: at.x - 80, y: at.y + 76 + 10 });
  point(form, 'down', 0, 0);
  point(form, 'up', 0, 0);
  expect(node(container, 'ep:2')).toHaveAttribute('data-sel');
});

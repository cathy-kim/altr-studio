import { expect, test } from 'vitest';
import type { FlowGraph } from './flow-graph.ts';
import { addVersion, autoLayout, chooseVersion, defaultPositions, EMPTY_LAYOUT, fitView, fromSavedLayout, imageKey, moveNode, moveTile, panBy, parseLayoutState, positionsFor, resetView, toSavedLayout, versionsOf, zoomByWheel, zoomLabel, ZOOM_MAX, ZOOM_MIN } from './layout.ts';

const graph: FlowGraph = {
  kind: 'story',
  nodes: [
    { id: 'cast:a', kind: 'cast', title: 'A', ref: { type: 'character', id: 'a' } },
    { id: 'ep:1', kind: 'episode', title: '1', ref: { type: 'episode', id: '1' } },
    { id: 'ep:2', kind: 'episode', title: '2', ref: { type: 'episode', id: '2' } },
    { id: 'var:v', kind: 'variable', title: 'v', ref: { type: 'variable', id: 'v' } },
  ],
  edges: [{ from: 'ep:1', to: 'ep:2' }],
};

test('default positions never overlap', () => {
  const pos = defaultPositions(graph);
  const keys = Object.values(pos).map(p => p.x + ',' + p.y);
  expect(new Set(keys).size).toBe(graph.nodes.length);
  expect(pos['ep:2']?.x ?? 0).toBeGreaterThan(pos['ep:1']?.x ?? Infinity);
});

test('saved coordinates win, unknown saved ids are ignored', () => {
  const layout = moveNode(EMPTY_LAYOUT, 'ep:1', { x: 900, y: 700 });
  const withGhost = moveNode(layout, 'ep:gone', { x: 1, y: 1 });
  const pos = positionsFor(graph, withGhost);
  expect(pos['ep:1']).toEqual({ x: 900, y: 700 });
  expect(pos['ep:gone']).toBeUndefined();
});

test('auto layout returns dragged nodes to their first coordinates', () => {
  const dragged = moveNode(EMPTY_LAYOUT, 'ep:2', { x: 5, y: 5 });
  expect(positionsFor(graph, autoLayout(dragged))).toEqual(defaultPositions(graph));
});

test('wheel up zooms in, clamped to 160%', () => {
  expect(zoomByWheel(1, -400)).toBe(1.6);
  expect(zoomByWheel(1, -100)).toBe(1.15);
  expect(zoomByWheel(1.5, -4000)).toBe(ZOOM_MAX);
  expect(zoomByWheel(0.6, 4000)).toBe(ZOOM_MIN);
});

test('zoom label is a whole percent', () => {
  expect(zoomLabel(1)).toBe('100%');
  expect(zoomLabel(1.15)).toBe('115%');
});

test('panning changes only the view, not node coordinates', () => {
  const moved = moveNode(EMPTY_LAYOUT, 'ep:1', { x: 10, y: 20 });
  const panned = panBy(moved, 30, -12);
  expect(panned.view.pan).toEqual({ x: 30, y: -12 });
  expect(panned.nodes).toEqual(moved.nodes);
});

test('reset view returns to 100% at the origin', () => {
  const v = resetView({ ...EMPTY_LAYOUT, view: { zoom: 1.4, pan: { x: 9, y: 9 } } });
  expect(v.view).toEqual({ zoom: 1, pan: { x: 0, y: 0 } });
});

test('canvas tiles keep their drag offset', () => {
  const a = moveTile(EMPTY_LAYOUT, 'tile:cover', 12, -4);
  expect(moveTile(a, 'tile:cover', 3, 4).tiles['tile:cover']).toEqual({ dx: 15, dy: 0 });
});

test('work state file is parsed at the boundary, bad input falls back to empty', () => {
  const saved = JSON.parse(JSON.stringify(moveTile(moveNode(EMPTY_LAYOUT, 'ep:1', { x: 1, y: 2 }), 't', 3, 4)));
  expect(parseLayoutState(saved)).toEqual(saved);
  expect(parseLayoutState('nope')).toEqual(EMPTY_LAYOUT);
  expect(parseLayoutState({ nodes: { 'ep:1': { x: 'a', y: 2 } }, view: { zoom: 99 } })).toEqual({ ...EMPTY_LAYOUT, view: { zoom: ZOOM_MAX, pan: { x: 0, y: 0 } } });
});


test('a node under a picture node stacks below the picture', () => {
  const graph = { kind: 'story' as const, edges: [], nodes: [
    { id: 'cast:a', kind: 'cast' as const, title: 'A', ref: { type: 'character' as const, id: 'a' } },
    { id: 'var:v', kind: 'variable' as const, title: 'V', ref: { type: 'variable' as const, id: 'v' } },
  ] };
  const plain = defaultPositions(graph);
  const tall = defaultPositions(graph, id => id === 'cast:a');
  expect(tall['var:v']!.y - tall['cast:a']!.y).toBeGreaterThan(plain['var:v']!.y - plain['cast:a']!.y);
  expect(tall['var:v']!.y - tall['cast:a']!.y).toBeGreaterThanOrEqual(173);
});

test('the main line runs three to a row and turns back under its end, endings sit beside the last episode', () => {
  const episode = (n: number) => ({ id: 'ep:' + n, kind: 'episode' as const, title: String(n), ref: { type: 'episode' as const, id: String(n) } });
  const ending = (id: string) => ({ id: 'ep:' + id, kind: 'ending' as const, title: id, ref: { type: 'episode' as const, id } });
  const story = { kind: 'story' as const, edges: [], nodes: [graph.nodes[0]!, episode(1), episode(2), episode(3), episode(4), ending('a'), ending('b'), graph.nodes[3]!] };
  const pos = defaultPositions(story, id => id.startsWith('ep:') && !['ep:a', 'ep:b'].includes(id));
  const [e1, e2, e3, e4, a, b] = ['ep:1', 'ep:2', 'ep:3', 'ep:4', 'ep:a', 'ep:b'].map(id => pos[id]!);
  expect([e1!.y, e2!.y, e3!.y]).toEqual([e1!.y, e1!.y, e1!.y]);
  expect(e2!.x - e1!.x).toBe(196);
  expect(e4).toEqual({ x: e3!.x, y: e1!.y + 228 });
  expect(a).toEqual({ x: e2!.x, y: e4!.y });
  expect(b).toEqual({ x: e2!.x, y: e4!.y + 104 });
  // Four episodes and two endings fit inside the mockup's 770px wide board at 100%.
  expect(Math.max(...Object.values(pos).map(p => p.x)) + 160).toBeLessThanOrEqual(772);
});

test('fit view keeps 100% when every node shows and zooms out just enough when not', () => {
  const size = () => ({ w: 160, h: 173 });
  const pos = { a: { x: 24, y: 24 }, b: { x: 612, y: 252 } };
  expect(fitView(pos, size, { width: 900, height: 600 })).toEqual(EMPTY_LAYOUT.view);
  const fit = fitView(pos, size, { width: 600, height: 400 });
  expect(fit.zoom).toBeLessThan(1);
  expect((612 + 160 + 24) * fit.zoom).toBeLessThanOrEqual(600);
  expect((252 + 173 + 24) * fit.zoom).toBeLessThanOrEqual(400);
  expect(fitView({ far: { x: 9000, y: 9000 } }, size, { width: 300, height: 300 }).zoom).toBe(ZOOM_MIN);
});

test('picture versions: a new drawing joins the end and is chosen, earlier ones stay; picking keeps the list', () => {
  const key = imageKey({ kind: 'scene', id: 'e2' });
  expect(key).toBe('scenes/e2');
  expect(imageKey({ kind: 'character', id: 'hero', expression: 'shy' })).toBe('characters/hero/shy');
  expect(imageKey({ kind: 'cover' })).toBe('cover');
  const one = addVersion(EMPTY_LAYOUT, key, 'assets/new1.png', ['assets/bg.png', undefined]);
  expect(one.images?.[key]).toEqual({ versions: ['assets/bg.png', 'assets/new1.png'], chosen: 'assets/new1.png' });
  const two = addVersion(one, key, 'assets/new2.png', ['assets/bg.png', 'assets/new1.png']);
  expect(versionsOf(two, key, ['assets/bg.png', 'assets/new2.png'])).toEqual(['assets/bg.png', 'assets/new1.png', 'assets/new2.png']);
  const picked = chooseVersion(two, key, 'assets/new1.png', ['assets/bg.png']);
  expect(picked.images?.[key]).toEqual({ versions: ['assets/bg.png', 'assets/new1.png', 'assets/new2.png'], chosen: 'assets/new1.png' });
  // The versions travel with the saved work state and come back.
  const saved = toSavedLayout(picked, ['flow']);
  expect(saved.images?.[key]?.chosen).toBe('assets/new1.png');
  expect(fromSavedLayout(saved).images).toEqual(picked.images);
  expect(fromSavedLayout(null).fresh).toBe(true);
  expect(fromSavedLayout(saved).fresh).toBeUndefined();
});

import { expect, test } from 'vitest';
import { appendSlot, edgeShape, NODE_W, nodeHeight, revealPan } from './geometry.ts';

test('an edge to a node on the right leaves the right side and ends just before the target', () => {
  const e = edgeShape({ at: { x: 0, y: 0 }, image: true }, { at: { x: 196, y: 0 }, image: true });
  expect(e.d.startsWith('M' + NODE_W + ' 80 ')).toBe(true);
  expect(e.end).toEqual({ x: 192, y: 80 });
});

test('an edge to a node on the left leaves the left side', () => {
  const e = edgeShape({ at: { x: 400, y: 0 }, image: false }, { at: { x: 0, y: 0 }, image: false });
  expect(e.d.startsWith('M400 38 ')).toBe(true);
  expect(e.end).toEqual({ x: NODE_W + 4, y: 38 });
});

test('stacked nodes connect bottom to top, and the edge follows the dragged node upward', () => {
  const down = edgeShape({ at: { x: 0, y: 0 }, image: true }, { at: { x: 40, y: 300 }, image: false });
  expect(down.d.startsWith('M80 ' + nodeHeight(true) + ' ')).toBe(true);
  expect(down.end).toEqual({ x: 120, y: 296 });
  const up = edgeShape({ at: { x: 0, y: 300 }, image: false }, { at: { x: 0, y: 0 }, image: false });
  expect(up.end).toEqual({ x: 80, y: nodeHeight(false) + 4 });
});

test('a new node goes one column right, stepping down past taken places', () => {
  expect(appendSlot({ a: { x: 24, y: 40 } }, { x: 24, y: 40 })).toEqual({ x: 220, y: 40 });
  const busy = { a: { x: 24, y: 40 }, b: { x: 220, y: 40 }, c: { x: 230, y: 236 } };
  expect(appendSlot(busy, { x: 24, y: 40 })).toEqual({ x: 220, y: 432 });
});

test('reveal pans only toward the new node and does nothing without a measured board', () => {
  expect(revealPan({ x: 0, y: 0 }, 1, { x: 1000, y: 40 }, { width: 780, height: 560 })).toEqual({ x: -470, y: 0 });
  expect(revealPan({ x: -10, y: 5 }, 1, { x: 0, y: 0 }, { width: 780, height: 560 })).toEqual({ x: -10, y: 5 });
  expect(revealPan({ x: 3, y: 4 }, 1, { x: 5000, y: 5000 }, { width: 0, height: 0 })).toEqual({ x: 3, y: 4 });
});

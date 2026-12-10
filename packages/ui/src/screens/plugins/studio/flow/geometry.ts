import type { Point } from '../state/layout.ts';

/** Node card size on the board, the same as the v5 mockup: 160 wide, 173 with a picture, 76 without. */
export const NODE_W = 160;
const IMG_H = 173;
const PLAIN_H = 76;
/** Side edges of a picture node meet it at the picture's middle, not the card's. */
const IMG_ANCHOR = 80;
const STEP = 196;
const CLEAR_X = 150;
const CLEAR_Y = 120;
/** Room kept right of and below a new node (its form opens under it) when the board pans to show it. */
const REVEAL_X = 250;
const REVEAL_Y = 330;

export const nodeHeight = (image: boolean): number => (image ? IMG_H : PLAIN_H);

/** h is the card's measured height when the board knows it (a wrapped note makes a card taller). */
export interface EdgeEnd { readonly at: Point; readonly image: boolean; readonly h?: number | undefined }
export interface EdgeShape { readonly d: string; readonly end: Point }

const curve = (a: Point, c1: Point, c2: Point, b: Point) =>
  'M' + a.x + ' ' + a.y + ' C' + c1.x + ' ' + c1.y + ' ' + c2.x + ' ' + c2.y + ' ' + b.x + ' ' + b.y;

/** An edge leaves the side of its node that faces the other one, so it follows a dragged node. */
export function edgeShape(a: EdgeEnd, b: EdgeEnd): EdgeShape {
  const ha = a.h ?? nodeHeight(a.image);
  const hb = b.h ?? nodeHeight(b.image);
  if (b.at.x >= a.at.x + NODE_W || b.at.x + NODE_W <= a.at.x) {
    const right = b.at.x >= a.at.x + NODE_W;
    const ay = a.at.y + (a.image ? IMG_ANCHOR : ha / 2);
    const by = b.at.y + (b.image ? IMG_ANCHOR : hb / 2);
    const sx = right ? a.at.x + NODE_W : a.at.x;
    const ex = right ? b.at.x - 4 : b.at.x + NODE_W + 4;
    const g = Math.max(18, Math.abs(ex - sx) / 2) * (right ? 1 : -1);
    return { d: curve({ x: sx, y: ay }, { x: sx + g, y: ay }, { x: ex - g, y: by }, { x: ex, y: by }), end: { x: ex, y: by } };
  }
  const down = b.at.y >= a.at.y;
  const sx = a.at.x + NODE_W / 2;
  const ex = b.at.x + NODE_W / 2;
  const sy = down ? a.at.y + ha : a.at.y;
  const ey = down ? b.at.y - 4 : b.at.y + hb + 4;
  const g = Math.max(18, Math.abs(ey - sy) / 2) * (down ? 1 : -1);
  return { d: curve({ x: sx, y: sy }, { x: sx, y: sy + g }, { x: ex, y: ey - g }, { x: ex, y: ey }), end: { x: ex, y: ey } };
}

/** Where a node added with + goes: one column right of its source, stepping down past any node already there. */
export function appendSlot(positions: Readonly<Record<string, Point>>, from: Point): Point {
  const taken = Object.values(positions);
  const busy = (x: number, y: number) => taken.some(p => Math.abs(p.x - x) < CLEAR_X && Math.abs(p.y - y) < CLEAR_Y);
  const x = from.x + STEP;
  let y = from.y;
  while (busy(x, y)) y += STEP;
  return { x, y };
}

export interface Viewport { readonly width: number; readonly height: number }

/** Pans left or up only as far as needed to show a new node and the form under it; never pans the other way. */
export function revealPan(pan: Point, zoom: number, slot: Point, view: Viewport): Point {
  if (view.width <= 0 || view.height <= 0) return pan;
  return {
    x: Math.min(pan.x, Math.round(view.width / zoom - (slot.x + REVEAL_X)) * zoom),
    y: Math.min(pan.y, Math.round(view.height / zoom - (slot.y + REVEAL_Y)) * zoom),
  };
}

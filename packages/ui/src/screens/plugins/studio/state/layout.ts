import type { StudioLayout, StudioTab } from '@opencharacter/core/studio';
import type { FlowGraph } from './flow-graph.ts';

export interface Point { readonly x: number; readonly y: number }
export interface TileOffset { readonly dx: number; readonly dy: number }
export interface FlowView { readonly zoom: number; readonly pan: Point }
/** Picture versions of one drawing target, oldest first, and the one the writer chose. */
export interface ImageVersions { readonly versions: readonly string[]; readonly chosen?: string }
/** Work state: lives outside the pack (never in pack.json or signed files). */
export interface LayoutState {
  readonly nodes: Readonly<Record<string, Point>>;
  readonly tiles: Readonly<Record<string, TileOffset>>;
  readonly view: FlowView;
  /** Picture versions by drawing target (imageKey). Redrawing keeps the earlier pictures here. */
  readonly images?: Readonly<Record<string, ImageVersions>>;
  /** The work had no saved state when it opened: the flow board fits its nodes into view once. */
  readonly fresh?: boolean;
}

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 1.6;
const WHEEL_STEP = 0.0015;
const COL = 196;
const ROW = 104;
/** Row step under a node with a picture (173px card plus the same gap as a plain row). */
const TALL_ROW = 201;
/** Rows of the main line, as in the mockup (40 then 268). */
const LINE_ROW = 228;
/** Main line nodes per row; the line turns back at the end of a row (1~3 on top, 4 under 3, endings beside 4). */
const LINE_COLS = 3;
const LEFT = 24;
const TOP = 24;
/** Most picture versions kept per target, the same bound the desktop work state file takes. */
export const MAX_IMAGE_VERSIONS = 40;

export const EMPTY_LAYOUT: LayoutState = { nodes: {}, tiles: {}, view: { zoom: 1, pan: { x: 0, y: 0 } } };

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** The place of the n-th main line slot: rows of LINE_COLS that turn back at each end (a snake), right of the side column. */
function lineSlot(n: number): Point {
  const row = Math.floor(n / LINE_COLS);
  const at = n % LINE_COLS;
  const col = row % 2 === 0 ? 1 + at : LINE_COLS - at;
  return { x: LEFT + COL * col, y: TOP + row * LINE_ROW };
}

/**
 * First coordinates: side nodes (cast, variables, expressions, lore) stack in the left column, the main line runs
 * right in rows of three and turns back under its end, endings stack in the slot after the line.
 * tall tells which nodes show a picture, so the node under one stacks below the picture instead of over it.
 */
export function defaultPositions(graph: FlowGraph, tall: (id: string) => boolean = () => false): Record<string, Point> {
  const out: Record<string, Point> = {};
  let side = TOP;
  let line = 0;
  const lineKinds = new Set(['episode', 'greeting', 'stage']);
  const step = (id: string) => (tall(id) ? TALL_ROW : ROW);
  for (const node of graph.nodes) {
    if (lineKinds.has(node.kind)) out[node.id] = lineSlot(line++);
  }
  const endSlot = lineSlot(line);
  let ends = endSlot.y;
  for (const node of graph.nodes) {
    if (node.kind === 'ending') { out[node.id] = { x: endSlot.x, y: ends }; ends += step(node.id); }
    else if (!lineKinds.has(node.kind)) { out[node.id] = { x: LEFT, y: side }; side += step(node.id); }
  }
  return out;
}

/** Room kept around the nodes when the board fits them into view. */
const FIT_MARGIN = 24;

/**
 * The view that shows every node: 100% at the origin when they already fit, else the largest zoom (not below ZOOM_MIN)
 * that fits their box. size gives each node's width and height.
 */
export function fitView(positions: Readonly<Record<string, Point>>, size: (id: string) => { w: number; h: number }, view: { width: number; height: number }): FlowView {
  const ids = Object.keys(positions);
  if (!ids.length || view.width <= 0 || view.height <= 0) return EMPTY_LAYOUT.view;
  const right = Math.max(...ids.map(id => positions[id]!.x + size(id).w)) + FIT_MARGIN;
  const bottom = Math.max(...ids.map(id => positions[id]!.y + size(id).h)) + FIT_MARGIN;
  if (right <= view.width && bottom <= view.height) return EMPTY_LAYOUT.view;
  const zoom = Math.max(ZOOM_MIN, Math.floor(Math.min(view.width / right, view.height / bottom) * 100) / 100);
  return { zoom, pan: { x: 0, y: 0 } };
}

export function positionsFor(graph: FlowGraph, layout: LayoutState, tall?: (id: string) => boolean): Record<string, Point> {
  const out = defaultPositions(graph, tall);
  for (const id of Object.keys(out)) {
    const saved = layout.nodes[id];
    if (saved) out[id] = saved;
  }
  return out;
}

export const moveNode = (layout: LayoutState, id: string, to: Point): LayoutState => ({ ...layout, nodes: { ...layout.nodes, [id]: to } });
export const autoLayout = (layout: LayoutState): LayoutState => ({ ...layout, nodes: {} });

export function moveTile(layout: LayoutState, id: string, dx: number, dy: number): LayoutState {
  const prev = layout.tiles[id] ?? { dx: 0, dy: 0 };
  return { ...layout, tiles: { ...layout.tiles, [id]: { dx: prev.dx + dx, dy: prev.dy + dy } } };
}

/** Wheel up (negative deltaY) zooms in; two decimals, clamped to 50%~160%. */
export const zoomByWheel = (zoom: number, deltaY: number): number => clampZoom(Number((zoom - deltaY * WHEEL_STEP).toFixed(2)));
export const zoomLabel = (zoom: number): string => Math.round(zoom * 100) + '%';
export const panBy = (layout: LayoutState, dx: number, dy: number): LayoutState =>
  ({ ...layout, view: { ...layout.view, pan: { x: layout.view.pan.x + dx, y: layout.view.pan.y + dy } } });
export const resetView = (layout: LayoutState): LayoutState => ({ ...layout, view: EMPTY_LAYOUT.view });

/** The picture versions key of a drawing target, the same as core's studioDrawTargetKey (the desktop keeps versions under it). */
export type DrawableTarget = { readonly kind: 'character'; readonly id: string; readonly expression?: string } | { readonly kind: 'cover' } | { readonly kind: 'scene'; readonly id: string };
/** A picture place on the canvas: a drawing target, or a scene's background (id is the scene id), which takes uploads only. */
export type ImageTarget = DrawableTarget | { readonly kind: 'background'; readonly id: string };
export function imageKey(target: ImageTarget): string {
  if (target.kind === 'cover') return 'cover';
  if (target.kind === 'background') return 'backgrounds/' + target.id;
  if (target.kind === 'scene') return 'scenes/' + target.id;
  return 'characters/' + target.id + (target.expression ? '/' + target.expression : '');
}

/** The versions of a target: what the work state kept, with the pack's own pictures (base, then current) in front when missing. */
export function versionsOf(layout: LayoutState, key: string, base: readonly (string | undefined)[]): string[] {
  const kept = layout.images?.[key]?.versions ?? [];
  const own = base.filter((p): p is string => typeof p === 'string' && p !== '');
  return [...new Set([...own.filter(p => !kept.includes(p)), ...kept])];
}

/** A new picture of a target: it joins the end of the versions (the earlier ones stay) and becomes the chosen one. */
export function addVersion(layout: LayoutState, key: string, path: string, before: readonly (string | undefined)[] = []): LayoutState {
  const versions = [...versionsOf(layout, key, before).filter(p => p !== path), path].slice(-MAX_IMAGE_VERSIONS);
  return { ...layout, images: { ...layout.images, [key]: { versions, chosen: path } } };
}

/** The writer picks a version; the list stays as it is. */
export function chooseVersion(layout: LayoutState, key: string, path: string, base: readonly (string | undefined)[] = []): LayoutState {
  const versions = versionsOf(layout, key, base).slice(-MAX_IMAGE_VERSIONS);
  return { ...layout, images: { ...layout.images, [key]: { versions, chosen: path } } };
}

/** Work state as the desktop keeps it (StudioLayout), and back. */
export function fromSavedLayout(saved: StudioLayout | null | undefined): LayoutState {
  if (!saved) return { ...EMPTY_LAYOUT, fresh: true };
  return { nodes: saved.nodes, tiles: saved.canvas, view: EMPTY_LAYOUT.view, ...(saved.images ? { images: saved.images } : {}) };
}
export function toSavedLayout(state: LayoutState, tabs: readonly StudioTab[]): StudioLayout {
  const images = state.images && Object.keys(state.images).length
    ? Object.fromEntries(Object.entries(state.images).map(([key, v]) => [key, { versions: [...v.versions], ...(v.chosen ? { chosen: v.chosen } : {}) }]))
    : undefined;
  return { nodes: { ...state.nodes }, canvas: { ...state.tiles }, tabs: [...tabs], ...(images ? { images } : {}) };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parseMap<T>(raw: unknown, read: (v: Record<string, unknown>) => T | undefined): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const parsed = isRecord(value) ? read(value) : undefined;
    if (parsed) out[key] = parsed;
  }
  return out;
}

/** Parses the work state file read from disk or relay; anything malformed is dropped. */
export function parseLayoutState(raw: unknown): LayoutState {
  if (!isRecord(raw)) return EMPTY_LAYOUT;
  const view = isRecord(raw.view) ? raw.view : {};
  const pan = isRecord(view.pan) && num(view.pan.x) && num(view.pan.y) ? { x: view.pan.x, y: view.pan.y } : EMPTY_LAYOUT.view.pan;
  return {
    nodes: parseMap(raw.nodes, v => (num(v.x) && num(v.y) ? { x: v.x, y: v.y } : undefined)),
    tiles: parseMap(raw.tiles, v => (num(v.dx) && num(v.dy) ? { dx: v.dx, dy: v.dy } : undefined)),
    view: { zoom: num(view.zoom) ? clampZoom(view.zoom) : 1, pan },
  };
}

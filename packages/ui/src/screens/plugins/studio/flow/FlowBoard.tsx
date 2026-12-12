import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type WheelEvent } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import type { FlowGraph, FlowNode, FlowNodeKind } from '../state/flow-graph.ts';
import { fitView, moveNode, panBy, positionsFor, zoomByWheel, type FlowView, type LayoutState, type Point } from '../state/layout.ts';
import { appendSlot, edgeShape, nodeHeight, NODE_W, revealPan } from './geometry.ts';
import { FlowIcon } from './FlowIcons.tsx';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import { PresenceCursor } from './PresenceCursor.tsx';
import './flow.css';

/** What the board shows on a node besides its kind and title: the picture and the one-line note under the title. */
export interface FlowNodeLook { readonly image?: string; readonly sub?: string }

export interface FlowBoardProps {
  readonly graph: FlowGraph;
  /** Work state (node places, pan, zoom). The board only reports changes; the owner saves them outside the pack. */
  readonly layout: LayoutState;
  readonly onLayout: (next: LayoutState) => void;
  readonly selected?: string | null;
  /** A click on a node selects it; a click on the empty board clears the selection. */
  readonly onSelect?: (id: string | null) => void;
  /** The + at a node's end adds the next episode (or stage) after it and resolves the new node id, which the board places next to it and selects. */
  readonly onAppend?: (from: FlowNode) => Promise<string | undefined> | string | undefined;
  readonly look?: (node: FlowNode) => FlowNodeLook;
  /** Opens under the selected node, such as the node form. */
  readonly form?: ReactNode;
  /** The node the onboarding tour rings (data-tour="node"). */
  readonly tour?: string | null;
  /**
   * When the work opens without a saved state (layout.fresh), the board fits every node into view once and reports
   * that view here. The view is not part of the saved work state.
   */
  readonly onFit?: (view: FlowView) => void;
  /** 팀 작품에서 다른 사람이 보고 있거나 편집 중인 노드(노드 id → 이름·편집 중). 편집 중이면 색 테두리와 "편집 중" 표. */
  readonly peers?: ReadonlyMap<string, { readonly name: string; readonly editing: boolean }>;
}

interface Press {
  readonly what: 'node' | 'pan';
  readonly id: string;
  readonly start: Point;
  readonly origin: Point;
  readonly scale: number;
  moved: boolean;
}

const DRAG_SLOP = 4;
const NO_APPEND: ReadonlySet<FlowNodeKind> = new Set(['variable']);

/** Rendered size over layout size, so a pointer delta becomes a board delta inside a scaled window or zoomed layer. */
function scaleOf(el: HTMLElement | null, fallback: number): number {
  if (!el || el.offsetWidth === 0) return fallback;
  const rendered = el.getBoundingClientRect().width;
  return rendered > 0 ? rendered / el.offsetWidth : fallback;
}

function kindLabel(node: FlowNode, n: number): string {
  switch (node.kind) {
    case 'cast': return t('plugins-studio.v5NodeCast');
    case 'episode': return t('plugins-studio.v5NodeEpisode', { n });
    case 'ending': return t('plugins-studio.v5NodeEnding');
    case 'variable': return t('plugins-studio.v5NodeVariable');
    case 'greeting': return t('plugins-studio.v5NodeGreeting');
    case 'stage': return t('plugins-studio.v5NodeStage', { n });
    case 'expressions': return t('plugins-studio.v5NodeExpressions');
    case 'lore': return t('plugins-studio.v5NodeMemory');
  }
}

/** Episodes and relationship stages are numbered in graph order. */
function numbering(graph: FlowGraph): Map<string, number> {
  const counts = new Map<FlowNodeKind, number>();
  const out = new Map<string, number>();
  for (const node of graph.nodes) {
    const n = (counts.get(node.kind) ?? 0) + 1;
    counts.set(node.kind, n);
    out.set(node.id, n);
  }
  return out;
}

const NO_LOOK: FlowNodeLook = {};

export function FlowBoard({ graph, layout, onLayout, selected = null, onSelect, onAppend, look, form, tour = null, onFit, peers }: FlowBoardProps) {
  useI18n();
  const boardRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const [drag, setDrag] = useState<{ readonly id: string; readonly at: Point } | null>(null);
  const [panning, setPanning] = useState<Point | null>(null);
  const [front, setFront] = useState<string | null>(null);

  const looks = useMemo(() => new Map(graph.nodes.map(node => [node.id, look?.(node) ?? NO_LOOK])), [graph, look]);
  const saved = useMemo(() => positionsFor(graph, layout, id => Boolean(looks.get(id)?.image)), [graph, layout, looks]);
  const latest = useRef({ layout, saved });
  useEffect(() => { latest.current = { layout, saved }; }, [layout, saved]);
  const numbers = useMemo(() => numbering(graph), [graph]);
  const hasNext = useMemo(() => new Set(graph.edges.map(e => e.from)), [graph]);
  const ordered = useMemo(() => {
    const last = graph.nodes.find(node => node.id === front);
    return last ? [...graph.nodes.filter(node => node !== last), last] : graph.nodes;
  }, [graph, front]);

  const positions = drag ? { ...saved, [drag.id]: drag.at } : saved;
  const pan = panning ?? layout.view.pan;
  const zoom = layout.view.zoom;
  const hasImage = (id: string) => Boolean(looks.get(id)?.image);

  // Card heights as drawn: a note that wraps to two lines makes a card taller, and edges and the form follow it.
  const [heights, setHeights] = useState<Readonly<Record<string, number>>>({});
  useLayoutEffect(() => {
    const cards = panRef.current?.querySelectorAll<HTMLElement>('[data-studio="node"]') ?? [];
    const next: Record<string, number> = {};
    cards.forEach(el => { const id = el.dataset.node; if (id && el.offsetHeight > 0) next[id] = el.offsetHeight; });
    setHeights(prev => (Object.keys(next).length === Object.keys(prev).length && Object.entries(next).every(([id, h]) => prev[id] === h) ? prev : next));
  });
  const heightOf = (id: string) => heights[id] ?? nodeHeight(hasImage(id));

  // A work opened for the first time shows every node: zoom out once when they do not fit at 100%.
  const fitted = useRef(false);
  useEffect(() => {
    const board = boardRef.current;
    if (fitted.current || !layout.fresh || !onFit || !board || board.clientWidth === 0) return;
    fitted.current = true;
    onFit(fitView(saved, id => ({ w: NODE_W, h: heights[id] ?? nodeHeight(Boolean(looks.get(id)?.image)) }), { width: board.clientWidth, height: board.clientHeight }));
  }, [layout.fresh, onFit, saved, heights, looks]);

  const delta = (p: Press, e: PointerEvent) => ({ x: (e.clientX - p.start.x) / p.scale, y: (e.clientY - p.start.y) / p.scale });

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-studio="node-add"], [data-flow-form]')) return;
    const nodeEl = target.closest<HTMLElement>('[data-studio="node"]');
    const id = nodeEl?.dataset.node;
    const start = { x: e.clientX, y: e.clientY };
    if (id) {
      setFront(id);
      press.current = { what: 'node', id, start, origin: positions[id] ?? { x: 0, y: 0 }, scale: scaleOf(panRef.current, zoom), moved: false };
    } else {
      press.current = { what: 'pan', id: '', start, origin: pan, scale: scaleOf(boardRef.current, 1), moved: false };
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p) return;
    const d = delta(p, e);
    if (!p.moved && Math.abs(d.x) + Math.abs(d.y) < DRAG_SLOP) return;
    p.moved = true;
    // 다른 사람이 편집 중인 노드는 옮기지 않는다(고르기·보기는 된다).
    if (p.what === 'node') { if (!peers?.get(p.id)?.editing) setDrag({ id: p.id, at: { x: Math.round(p.origin.x + d.x), y: Math.round(p.origin.y + d.y) } }); }
    else setPanning({ x: p.origin.x + d.x, y: p.origin.y + d.y });
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    setDrag(null);
    setPanning(null);
    if (!p) return;
    if (!p.moved) {
      onSelect?.(p.what === 'node' ? p.id : null);
      return;
    }
    const d = delta(p, e);
    if (p.what === 'node') {
      // 남이 편집 중인 노드를 끌었으면 옮기지 않고 고르기로 본다.
      if (peers?.get(p.id)?.editing) onSelect?.(p.id);
      else onLayout(moveNode(layout, p.id, { x: Math.round(p.origin.x + d.x), y: Math.round(p.origin.y + d.y) }));
    }
    else onLayout(panBy(layout, p.origin.x + d.x - layout.view.pan.x, p.origin.y + d.y - layout.view.pan.y));
  };

  const onPointerCancel = () => {
    press.current = null;
    setDrag(null);
    setPanning(null);
  };

  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const next = zoomByWheel(zoom, e.deltaY);
    if (next !== zoom) onLayout({ ...layout, view: { ...layout.view, zoom: next } });
  };

  const append = async (node: FlowNode) => {
    if (!onAppend) return;
    const id = await onAppend(node);
    if (!id) return;
    const now = latest.current;
    const from = now.saved[node.id];
    if (!from) return;
    const slot = appendSlot(now.saved, from);
    const board = boardRef.current;
    const view = revealPan(now.layout.view.pan, now.layout.view.zoom, slot, { width: board?.clientWidth ?? 0, height: board?.clientHeight ?? 0 });
    // Pin every node where it stands now: the new node can shift the default places of the rest (endings follow the main line).
    onLayout({ ...now.layout, nodes: { ...now.saved, [id]: slot }, view: { ...now.layout.view, pan: view } });
    setFront(id);
    onSelect?.(id);
  };

  const onNodeKey = (id: string) => (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    onSelect?.(id);
  };

  const at = selected ? positions[selected] : undefined;
  return <div ref={boardRef} className="oc-sv5f" data-studio="flow" data-graph={graph.kind} role="group" aria-label={t('plugins-studio.v5TabFlow')}
    data-panning={panning ? '' : undefined} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
    onPointerCancel={onPointerCancel} onWheel={onWheel}>
    <div ref={panRef} className="oc-sv5f-pan" data-studio="pan" data-zoom={zoom}
      style={{ transform: 'translate(' + pan.x + 'px, ' + pan.y + 'px) scale(' + zoom + ')' }}>
      <svg className="oc-sv5f-edges" width="1" height="1" aria-hidden="true" focusable="false">
        {graph.edges.map(edge => {
          const a = positions[edge.from];
          const b = positions[edge.to];
          if (!a || !b) return null;
          const shape = edgeShape({ at: a, image: hasImage(edge.from), h: heights[edge.from] }, { at: b, image: hasImage(edge.to), h: heights[edge.to] });
          return <g key={edge.from + '>' + edge.to} data-edge={edge.from + '>' + edge.to}>
            <path d={shape.d} data-soft={edge.dashed ? '' : undefined} />
            {edge.dashed ? null : <circle cx={shape.end.x} cy={shape.end.y} r="2.5" />}
          </g>;
        })}
      </svg>
      {ordered.map(node => {
        const p = positions[node.id];
        if (!p) return null;
        const { image, sub } = looks.get(node.id) ?? NO_LOOK;
        const on = node.id === selected;
        const peer = peers?.get(node.id);
        return <div key={node.id} className="oc-sv5f-node" data-studio="node" data-node={node.id} data-kind={node.kind} data-tour={node.id === tour ? 'node' : undefined}
          data-peer-editing={peer?.editing || undefined}
          data-plain={image ? undefined : ''} data-sel={on ? '' : undefined} data-dragging={drag?.id === node.id ? '' : undefined}
          style={{ left: p.x, top: p.y }}>
          <div className="oc-sv5f-node__card" role="button" tabIndex={0} aria-pressed={on} onKeyDown={onNodeKey(node.id)}>
            {image ? <span className="oc-sv5f-node__img"><AssetImg src={image} alt="" draggable={false} /></span> : null}
            <span className="oc-sv5f-node__text">
              <span className="oc-sv5f-node__kind"><FlowIcon name={node.kind} size={12} strokeWidth={1.9} />{kindLabel(node, numbers.get(node.id) ?? 1)}</span>
              <span className="oc-sv5f-node__title">{node.title}</span>
              {sub ? <span className="oc-sv5f-node__sub">{sub}</span> : null}
            </span>
          </div>
          {onAppend && !NO_APPEND.has(node.kind) && !peer?.editing
            ? <button type="button" className="oc-sv5f-node__add" data-studio="node-add" data-end={hasNext.has(node.id) ? undefined : ''}
              aria-label={t('plugins-studio.v5AppendAfter')} title={t('plugins-studio.v5AppendAfter')} onClick={() => { void append(node); }}>
              <FlowIcon name="plus" size={13} strokeWidth={2.2} />
            </button>
            : null}
          {peer ? <PresenceCursor name={peer.name} editing={peer.editing} label={peer.editing ? t('studio-team.peerEditing', { name: peer.name }) : t('studio-team.peerViewing', { name: peer.name })} /> : null}
        </div>;
      })}
      {at && form
        ? <div className="oc-sv5f-form" data-flow-form="" style={{ left: Math.max(4, at.x - 80), top: at.y + heightOf(selected ?? '') + 10 }}>{form}</div>
        : null}
    </div>
    <p className="oc-sv5f-hint">{t('plugins-studio.v5FlowHint')}</p>
  </div>;
}

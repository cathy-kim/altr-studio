import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type WheelEvent } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { moveTile, zoomByWheel, type LayoutState, type TileOffset } from '../state/layout.ts';
import { Waveform } from './Waveform.tsx';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import './canvas.css';

/** One thing on the canvas: a picture tile, a frame that groups tiles (a person, the scenes, the cover, the music) or a music track. */
export interface CanvasItem {
  readonly id: string;
  readonly kind: 'tile' | 'frame' | 'audio';
  readonly label: string;
  /** A frame's count line ("대표 1 · 표정 6"), a track's place ("1화"). */
  readonly meta?: string;
  readonly src?: string;
  /** A music track's audio file, drawn as a waveform. */
  readonly audio?: string;
  /** A slot with nothing in it yet (an expression not drawn, no music): drawn as an empty outline. */
  readonly empty?: boolean;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface CanvasBoardProps {
  readonly items: readonly CanvasItem[];
  /** Work state; tile offsets live in layout.tiles, outside the pack. */
  readonly layout: LayoutState;
  /** Called once per finished drag (or arrow-key nudge) with the moved layout; the caller saves the work state. */
  readonly onLayout: (next: LayoutState) => void;
  /** The prompt form under the selected tile; null when that tile has none. */
  readonly form?: (item: CanvasItem) => ReactNode;
  /** The "+ asset" tool: adds a picture to the work. Without it the tool is hidden. */
  readonly onAddAsset?: () => void;
}

interface Drag {
  readonly id: string;
  readonly sx: number;
  readonly sy: number;
  readonly k: number;
}

type Tool = 'select' | 'hand';

const NUDGE = 8;
const NUDGE_KEYS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-NUDGE, 0], ArrowRight: [NUDGE, 0], ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE],
};
const ZERO: TileOffset = { dx: 0, dy: 0 };
const FORM_GAP = 12;

/** Screen pixels per board pixel, so a drag follows the pointer when the board is scaled. */
function boardScale(el: HTMLElement): number {
  const width = el.getBoundingClientRect().width;
  return width > 0 && el.offsetWidth > 0 ? width / el.offsetWidth : 1;
}

const PATHS = {
  plus: ['M5 12h14', 'M12 5v14'],
  pointer: ['M4.04 4.65a.5.5 0 0 1 .61-.61l15.38 5.6a.5.5 0 0 1-.04.95l-6.2 1.75a1 1 0 0 0-.7.7l-1.75 6.2a.5.5 0 0 1-.95.04z'],
  hand: ['M18 11V6a2 2 0 0 0-4 0v5', 'M14 10V4a2 2 0 0 0-4 0v6', 'M10 10.5V6a2 2 0 0 0-4 0v8', 'M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15'],
  music: ['M9 18V5l12-2v13', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
} as const;

/** lucide icons (ISC), only the paths the canvas uses. */
function Icon({ name, size = 14 }: { name: keyof typeof PATHS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {PATHS[name].map(d => <path key={d} d={d} />)}
  </svg>;
}

/** The canvas tab: every tile, frame and track can be dragged; where it ends up is kept in the work state. The hand tool and the wheel move and zoom the view. */
export function CanvasBoard({ items, layout, onLayout, form, onAddAsset }: CanvasBoardProps) {
  useI18n();
  const drag = useRef<Drag | null>(null);
  const pan0 = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);
  const [live, setLive] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-canvas-form], [data-canvas-tools]')) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-canvas-item]');
    if (tool === 'hand' || !el) {
      pan0.current = { sx: e.clientX, sy: e.clientY, x: pan.x, y: pan.y };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      if (!el) setSelected(null);
      return;
    }
    const id = el.dataset.canvasItem!;
    drag.current = { id, sx: e.clientX, sy: e.clientY, k: boardScale(e.currentTarget) * zoom };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setSelected(id);
    setLive({ id, dx: 0, dy: 0 });
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const p = pan0.current;
    if (p) { setPan({ x: p.x + e.clientX - p.sx, y: p.y + e.clientY - p.sy }); return; }
    const d = drag.current;
    if (!d) return;
    setLive({ id: d.id, dx: (e.clientX - d.sx) / d.k, dy: (e.clientY - d.sy) / d.k });
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    pan0.current = null;
    const d = drag.current;
    drag.current = null;
    setLive(null);
    if (!d) return;
    const dx = Math.round((e.clientX - d.sx) / d.k);
    const dy = Math.round((e.clientY - d.sy) / d.k);
    if (dx || dy) onLayout(moveTile(layout, d.id, dx, dy));
  };
  const nudge = (id: string, e: KeyboardEvent<HTMLElement>) => {
    const step = NUDGE_KEYS[e.key];
    if (!step) return;
    e.preventDefault();
    onLayout(moveTile(layout, id, step[0], step[1]));
  };
  const wheel = (e: WheelEvent<HTMLDivElement>) => setZoom(z => zoomByWheel(z, e.deltaY));

  const offset = (id: string): TileOffset => {
    const saved = layout.tiles[id] ?? ZERO;
    if (live?.id !== id) return saved;
    return { dx: saved.dx + live.dx, dy: saved.dy + live.dy };
  };
  const ordered = [...items.filter(i => i.kind === 'frame'), ...items.filter(i => i.kind !== 'frame')];
  const chosen = items.find(i => i.id === selected && i.kind === 'tile');
  const chosenForm = chosen && form ? form(chosen) : null;
  const at = chosen ? offset(chosen.id) : ZERO;

  return <div className="oc-sv5-canvas" data-studio="canvas" data-tool={tool} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel}>
    <div className="oc-sv5-canvas__layer" data-studio="canvas-layer" style={{ transform: 'translate(' + pan.x + 'px, ' + pan.y + 'px) scale(' + zoom + ')' }}>
      {ordered.map(item => {
        const { dx, dy } = offset(item.id);
        return <div key={item.id} className={'oc-sv5-canvas__' + item.kind} data-studio={'canvas-' + item.kind} data-canvas-item={item.id}
          data-dx={dx} data-dy={dy} data-empty={item.empty || undefined} data-sel={selected === item.id || undefined} data-dragging={live?.id === item.id || undefined}
          role="group" aria-label={item.label} tabIndex={0} onKeyDown={e => nudge(item.id, e)}
          style={{ left: item.x, top: item.y, width: item.w, ...(item.kind === 'audio' ? {} : { height: item.h }), translate: dx + 'px ' + dy + 'px' }}>
          {item.src ? <AssetImg src={item.src} alt="" draggable={false} /> : null}
          {item.kind === 'audio' ? <Icon name="music" size={16} /> : null}
          {item.kind === 'audio' && !item.empty ? <Waveform src={item.audio} /> : null}
          <span className="oc-sv5-canvas__tag">{item.label}{item.meta ? <small>{item.meta}</small> : null}</span>
        </div>;
      })}
      {chosen && chosenForm
        ? <div className="oc-sv5-canvas__form" data-canvas-form="" style={{ left: chosen.x + at.dx, top: chosen.y + at.dy + chosen.h + FORM_GAP }}>{chosenForm}</div>
        : null}
    </div>
    <div className="oc-sv5-canvas__tools" data-canvas-tools="" role="toolbar" aria-label={t('plugins-studio.v5TabCanvas')}>
      {onAddAsset ? <>
        <button type="button" data-studio="canvas-add-asset" onClick={onAddAsset}><Icon name="plus" />{t('plugins-studio.v5CanvasAsset')}</button>
        <span className="oc-sv5-canvas__rule" aria-hidden="true" />
      </> : null}
      <button type="button" data-studio="canvas-select" aria-pressed={tool === 'select'} aria-label={t('plugins-studio.v5CanvasSelect')}
        title={t('plugins-studio.v5CanvasSelect')} onClick={() => setTool('select')}><Icon name="pointer" /></button>
      <button type="button" data-studio="canvas-hand" aria-pressed={tool === 'hand'} aria-label={t('plugins-studio.v5CanvasHand')}
        title={t('plugins-studio.v5CanvasHand')} onClick={() => setTool('hand')}><Icon name="hand" /></button>
      <span className="oc-sv5-canvas__rule" aria-hidden="true" />
      <button type="button" data-studio="canvas-zoom" title={t('plugins-studio.v5ZoomReset')}
        onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>{t('plugins-studio.v5ZoomValue', { percent: Math.round(zoom * 100) })}</button>
    </div>
  </div>;
}

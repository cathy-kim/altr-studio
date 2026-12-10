import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Bond, Character } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { graphLayout, tiesOf, type GraphLayout, type WorldGroup } from './world-model.ts';
import { PersonCard } from './PersonCard.tsx';
import './graph.css';

interface RelationGraphProps {
  readonly characters: readonly Character[];
  readonly groups: readonly WorldGroup[];
  readonly bonds: readonly Bond[];
  /** People that pass the search and tag filter; the rest fade. */
  readonly visible: ReadonlySet<string>;
  readonly selected: string | null;
  readonly onSelect: (id: string | null) => void;
  readonly assetUrl: (path: string) => string | undefined;
  /** Saves the whole bond list. Absent in view-only mode. */
  readonly onBonds?: ((bonds: Bond[]) => void) | undefined;
}

/** Width of the graph until the canvas has been measured (and in tests, where nothing is laid out). */
const FALLBACK_WIDTH = 930;

function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => { const w = entry?.contentRect.width; if (w) setWidth(Math.round(w)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

/** The relationship graph: one box per group, a face per person, a line per bond. Choosing a person lights their first-degree ties. */
export function RelationGraph({ characters, groups, bonds, visible, selected, onSelect, assetUrl, onBonds }: RelationGraphProps) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const layout = useMemo(() => graphLayout(groups, width), [groups, width]);
  const byId = useMemo(() => new Map(characters.map(c => [c.id, c])), [characters]);
  const near = useMemo(() => selected ? new Set(tiesOf(bonds, selected).map(tie => tie.other)) : null, [bonds, selected]);
  const lit = (id: string) => visible.has(id) && (!near || id === selected || near.has(id));
  const person = selected ? byId.get(selected) : undefined;
  return <div className="oc-wv-graph" data-studio="world-graph">
    <div className="oc-wv-canvas" ref={ref} onClick={e => { if (e.target === e.currentTarget) onSelect(null); }}>
    <div className="oc-wv-pan" style={{ width: layout.width, height: layout.height }}>
      <Edges layout={layout} bonds={bonds} selected={selected} />
      {layout.boxes.map(box => <section key={box.group.id} className="oc-wv-box" data-studio="world-group" data-kind={box.group.kind}
        data-dim={box.group.members.every(id => !lit(id)) || undefined} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-label={box.group.label}>
        <span className="oc-wv-box__label">{box.group.label}
          {box.group.kind === 'place' ? <span className="oc-wv-box__kind">{t('plugins-world.worldPlaceMark')}</span> : null}
          <span className="oc-wv-box__n">{box.group.members.length}</span></span>
        {box.group.members.map(id => {
          const c = byId.get(id);
          const at = layout.at.get(id);
          if (!c || !at) return null;
          const face = c.portrait ? assetUrl(c.portrait) : undefined;
          return <button key={id} type="button" className="oc-wv-node" data-studio="world-person" data-person={id}
            data-focus={id === selected || undefined} data-dim={!lit(id) || undefined} aria-pressed={id === selected}
            style={{ left: at.x - 14 - box.x, top: at.y - 14 - box.y }} title={c.name} onClick={() => onSelect(id === selected ? null : id)}>
            <span className="oc-wv-node__face" style={face ? { backgroundImage: `url("${face}")` } : undefined}>{face ? null : c.name.slice(0, 1)}</span>
            <span className="oc-wv-node__name">{c.name.split(/\s+/)[0]}</span>
          </button>;
        })}
      </section>)}
    </div>
    </div>
    {person ? <PersonCard person={person} characters={characters} bonds={bonds} assetUrl={assetUrl} onClose={() => onSelect(null)} onBonds={onBonds} /> : null}
  </div>;
}

/** All bond lines as one SVG, drawn again only when the layout, the bonds or the selection change. */
const Edges = memo(function Edges({ layout, bonds, selected }: { layout: GraphLayout; bonds: readonly Bond[]; selected: string | null }) {
  return <svg className="oc-wv-edges" width={layout.width} height={layout.height} aria-hidden="true">
    {bonds.map((b, i) => {
      const p = layout.at.get(b.a), q = layout.at.get(b.b);
      if (!p || !q) return null;
      const hot = selected !== null && (b.a === selected || b.b === selected);
      return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} data-hot={hot || undefined} data-dim={(selected !== null && !hot) || undefined} />;
    })}
  </svg>;
});

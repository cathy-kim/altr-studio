import type { Arc, Character, Pack } from '@opencharacter/core/studio';
import type { FlowNode, FlowRef } from '../../state/flow-graph.ts';

/** The six faces in the order the assets tab and the expressions node show them. */
export const EXPRESSION_ORDER = ['calm', 'smile', 'sad', 'angry', 'shy', 'surprise'] as const;
export type Expression = (typeof EXPRESSION_ORDER)[number];

export type CharchatFieldKey = 'persona' | 'speech' | 'greeting' | 'text' | 'condition';
export interface CharchatField { readonly key: CharchatFieldKey; readonly value: string }
export interface Range { readonly min?: number; readonly max?: number }

const DEFAULT_VAR = 'rapport';

/** "min~max" with either side left out when open. */
export function formatRange({ min, max }: Range): string {
  return (min === undefined ? '' : String(min)) + '~' + (max === undefined ? '' : String(max));
}

const toNumber = (s: string): number | undefined => {
  const t = s.trim();
  if (t === '') return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
};

/** Reads "30~70", "30~", "~30" or "30" (= from 30). Anything the arc schema would refuse is undefined. */
export function parseRange(text: string): Range | undefined {
  const parts = text.split('~');
  if (parts.length > 2) return undefined;
  const min = toNumber(parts[0] ?? '');
  const max = parts.length === 2 ? toNumber(parts[1] ?? '') : undefined;
  if (Number.isNaN(min) || Number.isNaN(max)) return undefined;
  if (min === undefined && max === undefined) return undefined;
  if (min !== undefined && max !== undefined && min > max) return undefined;
  const out: { min?: number; max?: number } = {};
  if (min !== undefined) out.min = min;
  if (max !== undefined) out.max = max;
  return out;
}

const characterOf = (pack: Pack, id: string) => pack.characters.find(c => c.id === id);
const arcOf = (pack: Pack, ref: Extract<FlowRef, { type: 'arc' }>) => characterOf(pack, ref.characterId)?.arcs?.find(a => a.id === ref.id);

/** What the node form lets the creator edit on a chat node. Variables, expressions and memory have no text fields. */
export function charchatFields(pack: Pack, node: FlowNode): CharchatField[] {
  const ref = node.ref;
  if (ref.type === 'character') {
    const c = characterOf(pack, ref.id);
    return c ? [{ key: 'persona', value: c.persona }, { key: 'speech', value: c.speech }] : [];
  }
  if (ref.type === 'greeting') {
    const c = characterOf(pack, ref.id);
    return c ? [{ key: 'greeting', value: c.greeting }] : [];
  }
  if (ref.type === 'arc') {
    const arc = arcOf(pack, ref);
    return arc ? [{ key: 'text', value: arc.text }, { key: 'condition', value: formatRange(arc) }] : [];
  }
  return [];
}

function withCharacter(pack: Pack, id: string, change: (c: Character) => Character | undefined): Pack {
  const index = pack.characters.findIndex(c => c.id === id);
  const current = pack.characters[index];
  if (!current) return pack;
  const next = change(current);
  if (!next) return pack;
  const characters = [...pack.characters];
  characters[index] = next;
  return { ...pack, characters };
}

function withArc(arc: Arc, key: CharchatFieldKey, value: string): Arc | undefined {
  if (key === 'text') return { ...arc, text: value };
  if (key !== 'condition') return undefined;
  const range = parseRange(value);
  if (!range) return undefined;
  const { min: _min, max: _max, ...rest } = arc;
  return { ...rest, ...range };
}

/** Saves one form field into the pack (no schema change). Empty text or an unreadable range returns the same pack. */
export function applyCharchatField(pack: Pack, ref: FlowRef, key: CharchatFieldKey, value: string): Pack {
  if (key !== 'condition' && value.trim() === '') return pack;
  if (ref.type === 'character' && (key === 'persona' || key === 'speech')) return withCharacter(pack, ref.id, c => ({ ...c, [key]: value }));
  if (ref.type === 'greeting' && key === 'greeting') return withCharacter(pack, ref.id, c => ({ ...c, greeting: value }));
  if (ref.type !== 'arc') return pack;
  return withCharacter(pack, ref.characterId, c => {
    const arcs = c.arcs ?? [];
    const i = arcs.findIndex(a => a.id === ref.id);
    const current = arcs[i];
    const next = current ? withArc(current, key, value) : undefined;
    if (!next) return undefined;
    const copy = [...arcs];
    copy[i] = next;
    return { ...c, arcs: copy };
  });
}

function freshArcId(arcs: readonly Arc[]): string {
  const taken = new Set(arcs.map(a => a.id));
  let n = arcs.length + 1;
  while (taken.has('stage-' + n)) n++;
  return 'stage-' + n;
}

/** The + after the last stage: a new arc on the same variable that opens where the last one closes. */
export function appendStage(pack: Pack, characterId: string, text: string): { readonly pack: Pack; readonly nodeId?: string } {
  let nodeId: string | undefined;
  const next = withCharacter(pack, characterId, c => {
    const arcs = c.arcs ?? [];
    const last = arcs[arcs.length - 1];
    const min = last?.max ?? last?.min ?? 0;
    const arc: Arc = { id: freshArcId(arcs), var: last?.var ?? DEFAULT_VAR, min, text };
    nodeId = 'stage:' + arc.id;
    return { ...c, arcs: [...arcs, arc] };
  });
  return { pack: next, nodeId };
}

export function expressionSet(character: Character): { readonly expr: Expression; readonly path: string }[] {
  const faces = character.expressions;
  if (!faces) return [];
  return EXPRESSION_ORDER.map(expr => ({ expr, path: faces[expr] }));
}

export interface CharchatLook { readonly image?: string; readonly sub?: string }

/** Pictures and one-line notes for chat nodes on the flow board. image turns a pack path into a URL the screen can load. */
export function charchatLook(pack: Pack, image: (path: string) => string): (node: FlowNode) => CharchatLook {
  const pic = (path?: string) => (path ? image(path) : undefined);
  return node => {
    const ref = node.ref;
    if (ref.type === 'character') return { image: pic(characterOf(pack, ref.id)?.portrait) };
    if (ref.type === 'greeting') return { image: pic(characterOf(pack, ref.id)?.expressions?.calm) };
    if (ref.type === 'expressions') return { image: pic(characterOf(pack, ref.id)?.expressions?.shy) };
    if (ref.type !== 'arc') return {};
    const arc = arcOf(pack, ref);
    if (!arc) return {};
    const label = pack.story?.variables.find(v => v.id === arc.var)?.label ?? arc.var;
    return { sub: label + ' ' + formatRange(arc) };
  };
}

import type { Pack } from '@opencharacter/core/studio';
import { readStudioText, writeStudioText } from './studio-text.ts';
import type { NodeFieldKey, NodeFieldValues } from '../flow/node-form/fields.ts';
import type { FlowNode } from './flow-graph.ts';

/** Where each form field of a story graph node lives in the pack. Range is not a text place (see setNodeField). */
function placeOf(pack: Pack, node: FlowNode, key: NodeFieldKey): string | undefined {
  const ref = node.ref;
  if (ref.type === 'episode') {
    const episode = pack.story?.episodes.find(e => e.id === ref.id);
    if (!episode) return undefined;
    switch (key) {
      case 'prompt': return episode.sceneId && pack.story?.scenes?.some(s => s.id === episode.sceneId) ? 'scenes/' + episode.sceneId + '/header' : undefined;
      case 'summary': return 'episodes/' + ref.id + '/goal';
      case 'script': return 'episodes/' + ref.id + '/body';
      case 'cond': return 'episodes/' + ref.id + '/advanceWhen';
      case 'choice': return 'episodes/' + ref.id + '/choice';
      default: return undefined;
    }
  }
  if (ref.type === 'character') {
    if (key === 'summary') return 'characters/' + ref.id + '/persona';
    if (key === 'script') return 'characters/' + ref.id + '/speech';
  }
  return undefined;
}

/** The first sentence of a text, without its closing mark: a node's one-line note, a preview choice. */
export function firstClause(text: string): string {
  const first = text.trim().split(/(?<=[.!?。！？])\s+/u)[0] ?? '';
  return first.replace(/[.!?。！？]+$/u, '').trim();
}

/** "min~max" of a state value. */
export const rangeText = (min: number, max: number) => min + '~' + max;

/** Reads "0~100" into a range the state value schema accepts, or undefined. */
export function parseVarRange(text: string): { min: number; max: number } | undefined {
  const parts = text.split('~').map(s => s.trim());
  if (parts.length !== 2 || parts.some(p => p === '')) return undefined;
  const [min, max] = parts.map(Number) as [number, number];
  return Number.isFinite(min) && Number.isFinite(max) && min <= max ? { min, max } : undefined;
}

/** The node form values of a story graph node: episodes and endings, people (prompt is the scenario), state values (range). */
export function nodeValues(pack: Pack, node: FlowNode): NodeFieldValues {
  const ref = node.ref;
  if (ref.type === 'variable') {
    const v = pack.story?.variables.find(x => x.id === ref.id);
    return v ? { range: rangeText(v.min, v.max) } : {};
  }
  const out: Partial<Record<NodeFieldKey, string>> = {};
  for (const key of ['prompt', 'summary', 'script', 'cond', 'choice'] as const) {
    const place = placeOf(pack, node, key);
    const value = place ? readStudioText(pack, place) : undefined;
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * The pack with one node field changed, or null when the pack refuses it (an empty required field, an unreadable range).
 * A range keeps the initial value inside it.
 */
export function setNodeField(pack: Pack, node: FlowNode, key: NodeFieldKey, value: string): Pack | null {
  const ref = node.ref;
  if (ref.type === 'variable' && key === 'range') {
    const range = parseVarRange(value);
    const story = pack.story;
    if (!range || !story) return null;
    const variables = story.variables.map(v => v.id !== ref.id ? v : { ...v, ...range, initial: Math.min(range.max, Math.max(range.min, v.initial)) });
    return { ...pack, story: { ...story, variables } };
  }
  const place = placeOf(pack, node, key);
  return place ? writeStudioText(pack, place, value) : null;
}

/** The pack places an AI request on this node may change: the node's own record and, for episodes, its scene. */
export function nodePlaces(pack: Pack, node: FlowNode): string[] {
  const ref = node.ref;
  switch (ref.type) {
    case 'episode': {
      const sceneId = pack.story?.episodes.find(e => e.id === ref.id)?.sceneId;
      return ['episodes/' + ref.id, ...(sceneId ? ['scenes/' + sceneId] : [])];
    }
    case 'character': return ['characters/' + ref.id];
    case 'greeting': return ['characters/' + ref.id + '/greeting'];
    case 'arc': return ['arcs/' + ref.characterId + '/' + ref.id];
    case 'variable': return ['variables/' + ref.id];
    case 'expressions': return ['characters/' + ref.id];
    case 'lore': return ['lore'];
  }
}

/** Picture versions of an episode node, oldest first: the scene background, then the event picture. */
export function episodeVersions(pack: Pack, episodeId: string): string[] {
  const episode = pack.story?.episodes.find(e => e.id === episodeId);
  if (!episode) return [];
  const background = pack.story?.scenes?.find(s => s.id === episode.sceneId)?.background;
  return [...new Set([background, episode.cg?.image].filter((p): p is string => typeof p === 'string'))];
}

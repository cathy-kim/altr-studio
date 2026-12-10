import type { Character, Pack, Story } from '@opencharacter/core/studio';

export type FlowNodeKind = 'cast' | 'episode' | 'ending' | 'variable' | 'greeting' | 'stage' | 'expressions' | 'lore';
export type FlowRef =
  | { readonly type: 'character' | 'episode' | 'variable' | 'greeting' | 'expressions'; readonly id: string }
  | { readonly type: 'arc'; readonly id: string; readonly characterId: string }
  | { readonly type: 'lore' };
export interface FlowNode { readonly id: string; readonly kind: FlowNodeKind; readonly title: string; readonly ref: FlowRef }
export interface FlowEdge { readonly from: string; readonly to: string; readonly dashed?: boolean }
export interface FlowGraph { readonly kind: 'story' | 'chat'; readonly nodes: readonly FlowNode[]; readonly edges: readonly FlowEdge[] }

const castNode = (c: Character): FlowNode => ({ id: 'cast:' + c.id, kind: 'cast', title: c.name, ref: { type: 'character', id: c.id } });

/** An ending is an episode reached through a scene whose next names two or more scenes. */
function endingScenes(story: Story): Set<string> {
  const ids = new Set<string>();
  for (const scene of story.scenes ?? []) if ((scene.next?.length ?? 0) >= 2) scene.next?.forEach(id => ids.add(id));
  return ids;
}

/**
 * Episode numbers every Studio surface shows (flow, canvas, preview, publish check): the main-line episodes count 1..N
 * and an ending has no number, so "N화" means the same thing on every screen.
 */
export function episodeNumbers(story: Story): ReadonlyMap<string, number> {
  const endings = endingScenes(story);
  const numbers = new Map<string, number>();
  for (const ep of story.episodes) if (ep.sceneId === undefined || !endings.has(ep.sceneId)) numbers.set(ep.id, numbers.size + 1);
  return numbers;
}

function storyFlow(pack: Pack): FlowGraph {
  const casts = pack.characters.map(castNode);
  const story = pack.story;
  if (!story) return { kind: 'story', nodes: casts, edges: [] };
  const endings = endingScenes(story);
  const isEnding = (sceneId?: string) => sceneId !== undefined && endings.has(sceneId);
  const episodes: FlowNode[] = story.episodes.map(ep => ({
    id: 'ep:' + ep.id, kind: isEnding(ep.sceneId) ? 'ending' : 'episode', title: ep.title, ref: { type: 'episode', id: ep.id },
  }));
  const variables: FlowNode[] = story.variables.map(v => ({ id: 'var:' + v.id, kind: 'variable', title: v.label, ref: { type: 'variable', id: v.id } }));
  const edges: FlowEdge[] = [];
  const add = (edge: FlowEdge) => { if (!edges.some(e => e.from === edge.from && e.to === edge.to)) edges.push(edge); };
  const mainline = story.episodes.filter(ep => !isEnding(ep.sceneId));
  if (mainline[0]) for (const c of pack.characters) add({ from: 'cast:' + c.id, to: 'ep:' + mainline[0].id, dashed: true });
  mainline.forEach((ep, i) => { const next = mainline[i + 1]; if (next) add({ from: 'ep:' + ep.id, to: 'ep:' + next.id }); });
  for (const ep of story.episodes) {
    const scene = story.scenes?.find(s => s.id === ep.sceneId);
    for (const target of scene?.next ?? []) {
      for (const to of story.episodes.filter(e => e.sceneId === target)) if (to.id !== ep.id) add({ from: 'ep:' + ep.id, to: 'ep:' + to.id });
    }
  }
  for (const v of story.variables) {
    for (const ep of story.episodes) {
      if (isEnding(ep.sceneId) && (ep.advanceWhen.includes(v.id) || ep.advanceWhen.includes(v.label))) add({ from: 'var:' + v.id, to: 'ep:' + ep.id, dashed: true });
    }
  }
  return { kind: 'story', nodes: [...casts, ...episodes, ...variables], edges };
}

function chatFlow(pack: Pack): FlowGraph {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const vars = new Map<string, string[]>();
  for (const c of pack.characters) {
    const greet = 'greet:' + c.id;
    nodes.push(castNode(c), { id: greet, kind: 'greeting', title: c.name, ref: { type: 'greeting', id: c.id } });
    edges.push({ from: 'cast:' + c.id, to: greet, dashed: true });
    let prev = greet;
    for (const arc of c.arcs ?? []) {
      const id = 'stage:' + arc.id;
      nodes.push({ id, kind: 'stage', title: arc.text, ref: { type: 'arc', id: arc.id, characterId: c.id } });
      edges.push({ from: prev, to: id });
      vars.set(arc.var, [...(vars.get(arc.var) ?? []), id]);
      prev = id;
    }
  }
  for (const [varId, stages] of vars) {
    const label = pack.story?.variables.find(v => v.id === varId)?.label ?? varId;
    nodes.push({ id: 'var:' + varId, kind: 'variable', title: label, ref: { type: 'variable', id: varId } });
    for (const to of stages) edges.push({ from: 'var:' + varId, to, dashed: true });
  }
  for (const c of pack.characters) {
    nodes.push({ id: 'face:' + c.id, kind: 'expressions', title: c.name, ref: { type: 'expressions', id: c.id } });
    edges.push({ from: 'cast:' + c.id, to: 'face:' + c.id, dashed: true });
  }
  if (pack.lore.length > 0) {
    nodes.push({ id: 'lore', kind: 'lore', title: String(pack.lore.length), ref: { type: 'lore' } });
    for (const c of pack.characters) edges.push({ from: 'cast:' + c.id, to: 'lore', dashed: true });
  }
  return { kind: 'chat', nodes, edges };
}

/** Pack to flow graph: story packs become an episode line with endings, character packs a relationship ladder. */
export function packToFlow(pack: Pack): FlowGraph {
  return pack.manifest.kind === 'character' ? chatFlow(pack) : storyFlow(pack);
}

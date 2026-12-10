import type { Pack, Story } from '@opencharacter/core/studio';
import { firstClause } from '../state/node-fields.ts';

/** The six expression slots a character pack can carry, in the order the preview cycles through them. */
export const EXPRESSIONS = ['calm', 'smile', 'surprise', 'shy', 'sad', 'angry'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** The value the preview meter shows: the story's first variable or the character's relation. */
export interface Meter { readonly id: string; readonly label: string; readonly initial: number; readonly min: number; readonly max: number }

/** A choice under a visual novel line. `to` is the scene index it opens; null starts over from the first scene. */
export interface VnChoice { readonly label: string; readonly to: number | null; readonly delta: number }

export interface VnScene {
  readonly episodeId: string;
  /** 1-based main-line episode number (the flow tab's "N화"); an ending has none. */
  readonly number?: number;
  readonly title: string;
  readonly who: string;
  readonly line: string;
  readonly image?: string;
  readonly choices: readonly VnChoice[];
}

export interface ChatStage { readonly text: string; readonly min?: number; readonly max?: number }

export type PreviewScript =
  | { readonly kind: 'story'; readonly scenes: readonly VnScene[]; readonly meter: Meter | null; readonly characterId?: string }
  | {
    readonly kind: 'chat'; readonly characterId: string; readonly name: string; readonly greeting: string;
    readonly portrait?: string; readonly faces: Partial<Record<Expression, string>>; readonly meter: Meter | null; readonly stages: readonly ChatStage[];
  };

/** The first paragraph of a body, so a long episode reads as one line in the dialogue box. */
const firstParagraph = (text: string) => text.trim().split(/\n\s*\n/)[0]?.trim() ?? '';

/** Choice weights follow the mockup: the first choice moves the meter by 15% of its range, the others by 5%. */
const step = (meter: Meter | null, first: boolean) => meter ? Math.round((meter.max - meter.min) * (first ? 0.15 : 0.05)) : 0;

function storyMeter(story: Story): Meter | null {
  const v = story.variables[0];
  if (v) return { id: v.id, label: v.label, initial: v.initial, min: v.min, max: v.max };
  const r = story.relations?.[0];
  return r ? { id: r.id, label: r.label, initial: r.initial, min: r.min, max: r.max } : null;
}

function storyScript(pack: Pack): PreviewScript | null {
  const story = pack.story;
  if (!story) return null;
  const meter = storyMeter(story);
  const episodes = story.episodes;
  const branchTargets = new Set((story.scenes ?? []).filter(s => (s.next?.length ?? 0) >= 2).flatMap(s => s.next ?? []));
  const mainline = episodes.filter(ep => !(ep.sceneId && branchTargets.has(ep.sceneId)));
  const nameOf = (id?: string) => pack.characters.find(c => c.id === id)?.name;
  const scenes = episodes.map((ep): VnScene => {
    const scene = story.scenes?.find(s => s.id === ep.sceneId);
    const lead = pack.characters.find(c => c.id === scene?.cast[0]) ?? pack.characters[0];
    const targets = (scene?.next ?? []).flatMap(id => episodes.filter(e => e.sceneId === id && e.id !== ep.id));
    const at = mainline.indexOf(ep);
    const following = at >= 0 ? mainline[at + 1] : undefined;
    let next = targets;
    if (!next.length && following) next = [following];
    // A choice reads as the line the reader picks: the target's own choice line when it has one. Without it,
    // into a branch, the branch's own condition; along the line, this episode's condition.
    const choices: VnChoice[] = next.map((target, n) => ({
      label: target.choice?.trim() || firstClause(targets.length >= 2 ? target.advanceWhen : ep.advanceWhen) || target.title,
      to: episodes.indexOf(target), delta: step(meter, n === 0),
    }));
    return {
      episodeId: ep.id, ...(at >= 0 ? { number: at + 1 } : {}), title: ep.title, who: nameOf(scene?.cast[0]) ?? lead?.name ?? '',
      line: firstParagraph(ep.body ?? ep.goal), image: ep.cg?.image ?? scene?.background ?? lead?.portrait,
      choices: choices.length ? choices : [{ label: '', to: null, delta: 0 }],
    };
  });
  return { kind: 'story', scenes, meter, characterId: pack.characters[0]?.id };
}

function chatScript(pack: Pack): PreviewScript | null {
  const c = pack.characters[0];
  if (!c) return null;
  const arcs = c.arcs ?? [];
  const varId = arcs[0]?.var;
  const relation = pack.story?.relations?.find(r => r.id === varId) ?? pack.story?.relations?.find(r => r.from === c.id);
  const variable = pack.story?.variables.find(v => v.id === varId);
  const source = relation ?? variable;
  const meter = source ? { id: source.id, label: source.label, initial: source.initial, min: source.min, max: source.max } : null;
  return {
    kind: 'chat', characterId: c.id, name: c.name, greeting: c.greeting, portrait: c.portrait, faces: c.expressions ?? {}, meter,
    stages: arcs.map(a => ({ text: a.text, min: a.min, max: a.max })),
  };
}

/** Pack to the preview the tab plays: story packs read as a visual novel, character packs as a character chat. */
export function packToPreview(pack: Pack): PreviewScript | null {
  return pack.manifest.kind === 'character' ? chatScript(pack) : storyScript(pack);
}

export const clampMeter = (meter: Meter | null, value: number) => meter ? Math.min(meter.max, Math.max(meter.min, value)) : value;

/** The relationship stage a chat preview is in: the last stage whose range holds the value. */
export function stageAt(stages: readonly ChatStage[], value: number): ChatStage | null {
  let found: ChatStage | null = null;
  for (const s of stages) if ((s.min === undefined || value >= s.min) && (s.max === undefined || value <= s.max)) found = s;
  return found;
}

/** Where AI play left the story: the scene of the last turn that named an episode, and the meter value it set. */
export function afterPlay(script: Extract<PreviewScript, { kind: 'story' }>, turns: readonly { episodeId?: string; variables?: Record<string, number> }[], at: { index: number; value: number }) {
  let { index, value } = at;
  for (const turn of turns) {
    const found = turn.episodeId ? script.scenes.findIndex(s => s.episodeId === turn.episodeId) : -1;
    if (found >= 0) index = found;
    const next = script.meter ? turn.variables?.[script.meter.id] : undefined;
    if (next !== undefined) value = clampMeter(script.meter, next);
  }
  return { index, value };
}

import { productionBrief, type Character, type DraftInput, type Pack, type PackSummary, type Story, type StudioChatChange, type StudioLayout, type StudioTab } from '@opencharacter/core/studio';
import type { ChangeRecord } from './state/chat-turns.ts';
import { EMPTY_LAYOUT, type LayoutState } from './state/layout.ts';
import type { NodeFieldKey, NodeFieldValues } from './flow/node-form/fields.ts';
import type { CreateRequest, HomeExample, HomeWork, StudioKind, WorkStatus } from './home/home-model.ts';
import type { WelcomeDemoData } from './home/WelcomeDemo.tsx';
import { expressionSet } from './flow/charchat/charchat.ts';
import { packToFlow } from './state/flow-graph.ts';
import { getLocale, t } from '../../../i18n/index.ts';

/** Work state on disk (nodes, canvas, tabs) to the board state (nodes, tiles, view). The view is not saved. */
export function toLayoutState(saved: StudioLayout | null | undefined): LayoutState {
  if (!saved) return EMPTY_LAYOUT;
  return { nodes: saved.nodes, tiles: saved.canvas, view: EMPTY_LAYOUT.view };
}

export function toStudioLayout(state: LayoutState, tabs: readonly StudioTab[]): StudioLayout {
  return { nodes: { ...state.nodes }, canvas: { ...state.tiles }, tabs: [...tabs] };
}

export function homeWork(pack: PackSummary, cover?: string, status: WorkStatus = 'draft'): HomeWork {
  const kind = pack.kind === 'character' ? 'chat' : pack.format === 'vn' ? 'vn' : 'story';
  return { id: pack.id, title: pack.name, kind, status, ...(cover ? { cover } : {}) };
}

const packKind = (pack: Pack): StudioKind => pack.manifest.kind === 'character' ? 'chat' : pack.manifest.format === 'vn' ? 'vn' : 'story';

/** An example pack as a card of the home grid; following it puts the pack's one line (tagline) in the composer. */
export function homeExample(pack: Pack, url: (path: string) => string): HomeExample {
  const kind = packKind(pack);
  const lead = pack.characters[0];
  const recipe = pack.manifest.tagline?.trim() || lead?.persona.split('\n')[0]?.trim() || pack.manifest.name;
  const count = kind === 'chat' ? (lead ? expressionSet(lead).length : 0) : pack.story?.episodes.length ?? 0;
  const image = pack.manifest.cover ?? lead?.portrait;
  return { id: pack.manifest.id, title: pack.manifest.name, kind, recipe, ...(count ? { count } : {}), ...(image ? { image: url(image) } : {}) };
}

/** An example from the library list alone (no pack read): kind, cover or portrait, and the tagline to follow. */
export function summaryExample(pack: PackSummary, url: (path: string) => string): HomeExample {
  const kind: StudioKind = pack.kind === 'character' ? 'chat' : pack.format === 'vn' ? 'vn' : 'story';
  const image = pack.coverPath ?? pack.characters[0]?.portraitPath;
  return { id: pack.id, title: pack.name, kind, recipe: pack.tagline?.trim() || pack.name, ...(image ? { image: url(image) } : {}) };
}

/** Up to `limit` examples, taking kinds in turn so every kind chip has cards. */
export function mixExamples(examples: readonly HomeExample[], limit: number): HomeExample[] {
  const groups = new Map<StudioKind, HomeExample[]>();
  for (const example of examples) groups.set(example.kind, [...(groups.get(example.kind) ?? []), example]);
  const picked: HomeExample[] = [];
  for (let round = 0; picked.length < limit && [...groups.values()].some(list => list.length > round); round++) {
    for (const list of groups.values()) if (list[round] && picked.length < limit) picked.push(list[round]!);
  }
  return picked;
}

/** Art styles named in the example packs' scenes, in order and without repeats. */
export function exampleArtStyles(packs: readonly Pack[]): string[] {
  const styles = packs.flatMap(pack => pack.story?.scenes?.map(scene => scene.artStyle?.trim() ?? '') ?? []).filter(Boolean);
  return [...new Set(styles)];
}

/** The welcome popup's worked example, read from a story example with at least two episodes. */
export function welcomeDemo(pack: Pack, url: (path: string) => string): WelcomeDemoData | undefined {
  const story = pack.story;
  const lead = pack.characters[0];
  if (pack.manifest.kind !== 'story' || !story || story.episodes.length < 2 || !lead) return undefined;
  const episodes = story.episodes.slice(0, 3);
  const [, second, third] = episodes;
  const scenes = episodes.map(e => { const image = episodeImages(story, e.id)[0]; return { title: e.title, ...(image ? { image: url(image) } : {}) }; });
  const firstLine = (text?: string) => text?.split('\n').map(line => line.trim()).find(Boolean);
  const cover = pack.manifest.cover;
  return {
    title: pack.manifest.name,
    prompt: pack.manifest.tagline?.trim() || firstLine(lead.persona) || pack.manifest.name,
    ...(cover ? { cover: url(cover) } : {}),
    ...(lead.portrait ? { portrait: url(lead.portrait) } : {}),
    cast: lead.name,
    episodes: story.episodes.length,
    endings: packToFlow(pack).nodes.filter(n => n.kind === 'ending').length,
    scenes,
    request: t('plugins-studio.v5DemoRequestSample'),
    edited: second?.hook ?? firstLine(second?.body) ?? second?.goal ?? '',
    choice: second?.advanceWhen ?? '',
    lineBefore: second?.goal ?? '',
    lineAfter: third?.goal ?? second?.hook ?? '',
  };
}

/** What the home adds to a request: the text of picked reference files and the work it builds on. */
export interface CreateContext {
  readonly references?: readonly string[];
  readonly base?: Pack;
}

const MAX_LORE = 8000;

/**
 * The home composer's request as the editor's draft input; the name is the first line, cut to 40 characters.
 * A character chat makes a character pack, the other kinds a story (a visual novel with format vn). A world puts the
 * sentence in the lore (there is no world pack kind; the home says so); the art style, reference files and the base work's
 * lore and cast go there too. Answers asked before making follow the request as "question: answer" lines.
 */
export function draftFromRequest(request: CreateRequest, context: CreateContext = {}): DraftInput {
  const asked = request.text.trim();
  const name = Array.from(asked.split('\n')[0]?.trim() ?? asked).slice(0, 40).join('');
  // "Ask before making": the answers go with the request, one "question: answer" line each.
  // The production card's confirmed settings follow as one block the create run keeps to.
  const text = [asked, ...(request.answers ?? []).map(a => a.question + ': ' + a.answer),
    ...(request.production ? [productionBrief(request.production, getLocale())] : [])].join('\n');
  const kind = request.kind === 'chat' ? 'character' : 'story';
  const base = context.base;
  const lore = [
    request.kind === 'world' ? text : '',
    request.artStyle ? t('plugins-studio.v5ArtStyle') + ': ' + request.artStyle : '',
    ...(context.references ?? []),
    ...(base ? [...base.lore.map(entry => entry.content), ...base.characters.map(c => c.name + ': ' + c.persona)] : []),
  ].map(part => part.trim()).filter(Boolean).join('\n\n').slice(0, MAX_LORE);
  return {
    name, kind, genre: request.kind === 'auto' ? kind : request.kind, role: text, persona: text, lore,
    ...(request.kind === 'vn' ? { format: 'vn' as const } : {}),
    ...(request.provider ? { provider: request.provider as DraftInput['provider'] } : {}),
  };
}

/** An episode's node form values: summary is the goal, script the body, the condition advanceWhen. */
export function episodeValues(story: Story | undefined, id: string): NodeFieldValues {
  const episode = story?.episodes.find(e => e.id === id);
  if (!episode) return {};
  return { summary: episode.goal, script: episode.body ?? '', cond: episode.advanceWhen };
}

const EPISODE_FIELD: Partial<Record<NodeFieldKey, 'goal' | 'body' | 'advanceWhen'>> = { summary: 'goal', script: 'body', cond: 'advanceWhen' };

/** The story with one episode field changed; an empty required field leaves it as it was. */
export function setEpisodeField(story: Story, id: string, key: NodeFieldKey, value: string): Story {
  const field = EPISODE_FIELD[key];
  if (!field) return story;
  const text = value.trim();
  if (!text && field !== 'body') return story;
  return {
    ...story,
    episodes: story.episodes.map(e => {
      if (e.id !== id) return e;
      if (field === 'body' && !text) { const { body: _body, ...rest } = e; return rest; }
      return { ...e, [field]: text };
    }),
  };
}

/** Adds an empty episode right after `afterId` and returns its id. */
export function appendEpisode(story: Story, afterId: string, title: string, goal: string): { story: Story; id: string } {
  const taken = new Set(story.episodes.map(e => e.id));
  let n = story.episodes.length + 1;
  while (taken.has('ep-' + n)) n += 1;
  const id = 'ep-' + n;
  const at = story.episodes.findIndex(e => e.id === afterId);
  const episodes = [...story.episodes];
  episodes.splice(at < 0 ? episodes.length : at + 1, 0, { id, title, goal, advanceWhen: goal });
  return { story: { ...story, episodes }, id };
}

/** Picture versions of an episode: its event picture, then its scene background. */
export function episodeImages(story: Story | undefined, id: string): string[] {
  const episode = story?.episodes.find(e => e.id === id);
  if (!episode) return [];
  const background = story?.scenes?.find(s => s.id === episode.sceneId)?.background;
  return [episode.cg?.image, background].filter((path): path is string => typeof path === 'string');
}

const changePath = (change: Pick<StudioChatChange, 'characterId' | 'field'>) => 'characters/' + change.characterId + '/' + change.field;

export function chatChangeRecords(changes: readonly StudioChatChange[]): ChangeRecord[] {
  return changes.map(c => ({ path: changePath(c), before: c.before, after: c.after, applied: true }));
}

/** Writes each change's current value (after when applied, before when undone) into the characters. */
export function applyChangeRecords(characters: readonly Character[], changes: readonly ChangeRecord[]): Character[] {
  return characters.map(character => changes.reduce<Character>((next, change) => {
    const [section, id, field] = change.path.split('/');
    if (section !== 'characters' || id !== character.id) return next;
    if (field !== 'persona' && field !== 'speech' && field !== 'greeting') return next;
    return { ...next, [field]: change.applied ? change.after : change.before };
  }, character));
}

/** Names offered after "@": the cast, then the episode titles. */
export function mentionNames(pack: Pack): string[] {
  return [...pack.characters.map(c => c.name), ...(pack.story?.episodes.map(e => e.title) ?? [])];
}

/** The name shown for the signed-in account: the part of the email before @ (the account has no separate display name). */
export function accountNameOf(email: string): string {
  return email.split('@')[0]?.trim() ?? '';
}

import type { Pack, StudioChatChange } from '@opencharacter/core/studio';

/**
 * Text places Studio edits in a pack: the chat's changes, the node forms, docs and undo all use them. The UI keeps
 * its own copy because it takes types only from core; a test in the full app checks every function against core's
 * pack/studio-fields.ts (the desktop chat runner's rules), so both sides read and write the same places.
 * Paths: characters/<id>/<persona|speech|greeting|scenario>, episodes/<id>/<title|goal|body|advanceWhen|choice>,
 * scenes/<id>/header, lore/<id>/content, variables/<id>/label, arcs/<character id>/<stage id>/text, detail/html (the detail page HTML).
 */
/** The work's detail page HTML (detail.html). Emptying it removes the file; the reader's page falls back to the genre sections. */
export const DETAIL_HTML_PATH = 'detail/html';
const CHARACTER_FIELDS = ['persona', 'speech', 'greeting', 'scenario'] as const;
const EPISODE_FIELDS = ['title', 'goal', 'body', 'advanceWhen', 'choice'] as const;
/** Fields that may be emptied. The others refuse an empty text. */
const OPTIONAL = new Set(['scenario', 'body', 'choice']);

type CharacterField = typeof CHARACTER_FIELDS[number];
type EpisodeField = typeof EPISODE_FIELDS[number];
const isCharacterField = (f: string): f is CharacterField => (CHARACTER_FIELDS as readonly string[]).includes(f);
const isEpisodeField = (f: string): f is EpisodeField => (EPISODE_FIELDS as readonly string[]).includes(f);

/** The pack place of one chat change. An older change (characterId and field only) reads as the same path. */
export function studioChangePath(change: StudioChatChange): string | undefined {
  if (change.path) return change.path;
  return change.characterId && change.field ? 'characters/' + change.characterId + '/' + change.field : undefined;
}

/** The text at a path now: undefined when the place does not exist, an empty text for an empty optional field. */
export function readStudioText(pack: Pack, path: string): string | undefined {
  const [section, id, field, extra] = path.split('/');
  if (!section || !id) return undefined;
  if (section === 'characters' && field && isCharacterField(field) && extra === undefined) {
    const c = pack.characters.find(x => x.id === id);
    return c ? c[field] ?? '' : undefined;
  }
  if (section === 'episodes' && field && isEpisodeField(field) && extra === undefined) {
    const e = pack.story?.episodes.find(x => x.id === id);
    return e ? e[field] ?? '' : undefined;
  }
  if (section === 'scenes' && field === 'header' && extra === undefined) return pack.story?.scenes?.find(x => x.id === id)?.header;
  if (section === 'lore' && field === 'content' && extra === undefined) return pack.lore.find(x => x.id === id)?.content;
  if (section === 'variables' && field === 'label' && extra === undefined) return pack.story?.variables.find(x => x.id === id)?.label;
  if (section === 'arcs' && field && extra === 'text') return pack.characters.find(x => x.id === id)?.arcs?.find(a => a.id === field)?.text;
  if (path === DETAIL_HTML_PATH) return pack.detailHtml ?? '';
  return undefined;
}

/** Every editable place of a pack. */
export function studioTextPaths(pack: Pack): string[] {
  const out: string[] = [];
  for (const c of pack.characters) {
    for (const f of CHARACTER_FIELDS) out.push('characters/' + c.id + '/' + f);
    for (const a of c.arcs ?? []) out.push('arcs/' + c.id + '/' + a.id + '/text');
  }
  for (const e of pack.story?.episodes ?? []) for (const f of EPISODE_FIELDS) out.push('episodes/' + e.id + '/' + f);
  for (const s of pack.story?.scenes ?? []) out.push('scenes/' + s.id + '/header');
  for (const v of pack.story?.variables ?? []) out.push('variables/' + v.id + '/label');
  for (const l of pack.lore) out.push('lore/' + l.id + '/content');
  out.push(DETAIL_HTML_PATH);
  return out;
}

/**
 * The pack with one place changed, or null for a missing place or an emptied required field.
 * Only the changed section (characters, story or lore) becomes a new object, so a save writes only that section.
 */
export function writeStudioText(pack: Pack, path: string, text: string): Pack | null {
  if (readStudioText(pack, path) === undefined) return null;
  if (path === DETAIL_HTML_PATH) return { ...pack, detailHtml: text.trim() ? text : '' };
  const [section, id, field] = path.split('/') as [string, string, string];
  const empty = text.trim() === '';
  if (empty && !OPTIONAL.has(field)) return null;
  if (section === 'characters' && isCharacterField(field)) {
    return { ...pack, characters: pack.characters.map(c => {
      if (c.id !== id) return c;
      if (empty) { const { [field]: _drop, ...rest } = c; return { ...rest, ...(field === 'scenario' ? {} : { [field]: text }) } as typeof c; }
      return { ...c, [field]: text };
    }) };
  }
  if (section === 'arcs') {
    return { ...pack, characters: pack.characters.map(c => c.id !== id ? c : { ...c, arcs: (c.arcs ?? []).map(a => a.id === field ? { ...a, text } : a) }) };
  }
  if (section === 'lore') return { ...pack, lore: pack.lore.map(l => l.id === id ? { ...l, content: text } : l) };
  const story = pack.story;
  if (!story) return null;
  if (section === 'episodes' && isEpisodeField(field)) {
    return { ...pack, story: { ...story, episodes: story.episodes.map(e => {
      if (e.id !== id) return e;
      if (empty) { const { [field]: _drop, ...rest } = e; return rest as typeof e; }
      return { ...e, [field]: text };
    }) } };
  }
  if (section === 'scenes') return { ...pack, story: { ...story, scenes: (story.scenes ?? []).map(s => s.id === id ? { ...s, header: text } : s) } };
  if (section === 'variables') return { ...pack, story: { ...story, variables: story.variables.map(v => v.id === id ? { ...v, label: text } : v) } };
  return null;
}

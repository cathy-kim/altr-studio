import type { Bond, Character, LoreEntry, Pack, Story } from '@opencharacter/core/studio';

/** A box of the relationship graph: a faction, a place people call home, or the rest. */
export interface WorldGroup {
  readonly id: string;
  readonly label: string;
  readonly kind: 'faction' | 'place' | 'other';
  readonly members: readonly string[];
}

/** The id of the box that holds people in no faction or place. */
export const OTHER_GROUP = '__other';

/**
 * Groups the cast for the graph. A person goes to the first faction (in pack order) that lists them, else the first
 * place that lists them, else the rest. Empty boxes are dropped; bigger boxes come first so the columns pack tightly.
 */
export function worldGroups(pack: Pack, otherLabel: string): WorldGroup[] {
  const ids = new Set(pack.characters.map(c => c.id));
  const taken = new Set<string>();
  const groups: WorldGroup[] = [];
  const take = (id: string, label: string, kind: 'faction' | 'place', members: readonly string[] | undefined) => {
    const mine = (members ?? []).filter(m => ids.has(m) && !taken.has(m));
    mine.forEach(m => taken.add(m));
    if (mine.length) groups.push({ id, label, kind, members: mine });
  };
  for (const f of pack.story?.factions ?? []) take('faction:' + f.id, f.name, 'faction', f.members);
  for (const p of pack.story?.places ?? []) take('place:' + p.id, p.name, 'place', p.members);
  const rest = pack.characters.map(c => c.id).filter(id => !taken.has(id));
  if (rest.length) groups.push({ id: OTHER_GROUP, label: otherLabel, kind: 'other', members: rest });
  return groups.map((g, i) => ({ g, i })).sort((a, b) => b.g.members.length - a.g.members.length || a.i - b.i).map(x => x.g);
}

/** The tag filter values (a series, for example), shown only when the pack has two to six of them. */
export function worldTags(characters: readonly Character[]): string[] {
  const tags = [...new Set(characters.flatMap(c => c.tags ?? []))];
  return tags.length >= 2 && tags.length <= 6 ? tags : [];
}

/** People shown under a tag filter (all when no tag is chosen). */
export function visiblePeople(characters: readonly Character[], tag: string | null, query: string): Set<string> {
  const q = query.trim().toLowerCase();
  return new Set(characters.filter(c => (!tag || (c.tags ?? []).includes(tag)) && (!q || c.name.toLowerCase().includes(q))).map(c => c.id));
}

/** A person's first-degree ties, each with its index in story.bonds so it can be edited or removed. */
export interface Tie { readonly index: number; readonly other: string; readonly label: string }
export function tiesOf(bonds: readonly Bond[], id: string): Tie[] {
  return bonds.flatMap((b, index) => b.a === id ? [{ index, other: b.b, label: b.label }] : b.b === id ? [{ index, other: b.a, label: b.label }] : []);
}

export interface GraphBox { readonly group: WorldGroup; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export interface GraphLayout { readonly boxes: readonly GraphBox[]; readonly at: ReadonlyMap<string, { x: number; y: number }>; readonly width: number; readonly height: number }

/** Grid sizes of the graph, in CSS px. A person is a 28px face over an 11px name, in a cell PITCH wide. */
export const GRAPH = { pad: 12, gap: 10, pitchX: 54, pitchY: 49, head: 34, face: 28, perRow: 5 } as const;

/**
 * Lays the boxes out in columns (each box goes to the shortest column) and the people in rows of five inside them.
 * `at` holds each face's center, which the edges join.
 */
export function graphLayout(groups: readonly WorldGroup[], width: number): GraphLayout {
  const { pad, gap, pitchX, pitchY, head, face, perRow } = GRAPH;
  const colW = pad + (perRow - 1) * pitchX + pitchX + 6;
  const cols = Math.max(1, Math.floor((width - pad * 2 + gap) / (colW + gap)));
  const colY: number[] = Array.from({ length: cols }, () => pad);
  const boxes: GraphBox[] = [];
  const at = new Map<string, { x: number; y: number }>();
  for (const group of groups) {
    const n = group.members.length;
    const rows = Math.ceil(n / perRow);
    const h = head + (rows - 1) * pitchY + 45 + 10;
    const w = pad + (Math.min(n, perRow) - 1) * pitchX + pitchX + 6;
    const k = colY.indexOf(Math.min(...colY));
    const x = pad + k * (colW + gap), y = colY[k]!;
    boxes.push({ group, x, y, w, h });
    group.members.forEach((id, i) => at.set(id, { x: x + pad + (i % perRow) * pitchX + face / 2, y: y + head + Math.floor(i / perRow) * pitchY + face / 2 }));
    colY[k] = y + h + gap;
  }
  return { boxes, at, width: pad * 2 + cols * colW + (cols - 1) * gap, height: Math.max(...colY) - gap + pad };
}

/** Lore grouped by its category (extensions.category), in first-seen order; entries without one go last. */
export function loreCategories(lore: readonly LoreEntry[], uncategorized: string): { category: string; entries: LoreEntry[] }[] {
  const map = new Map<string, LoreEntry[]>();
  for (const entry of lore) {
    const raw = entry.extensions?.['category'];
    const category = typeof raw === 'string' && raw.trim() ? raw.trim() : uncategorized;
    map.set(category, [...(map.get(category) ?? []), entry]);
  }
  const list = [...map].map(([category, entries]) => ({ category, entries }));
  return [...list.filter(c => c.category !== uncategorized), ...list.filter(c => c.category === uncategorized)];
}

/** A pack with its story's bonds replaced. A pack without a story stays as it is (bonds live in the story). */
export function withBonds(pack: Pack, bonds: readonly Bond[]): Pack {
  if (!pack.story) return pack;
  return { ...pack, story: { ...pack.story, bonds: [...bonds] } };
}

/** A pack with one lore entry's content (and keys, when given) replaced. */
export function withLore(pack: Pack, id: string, patch: { content?: string; keys?: readonly string[] }): Pack {
  return { ...pack, lore: pack.lore.map(l => l.id === id ? { ...l, ...(patch.content !== undefined ? { content: patch.content } : {}), ...(patch.keys ? { keys: [...patch.keys] } : {}) } : l) };
}

type StoryList = 'timeline' | 'factions' | 'places';
/** A pack with one of the story's world lists replaced; an empty list is removed rather than saved empty. */
export function withStoryList<K extends StoryList>(pack: Pack, key: K, items: NonNullable<Story[K]>): Pack {
  if (!pack.story) return pack;
  const { [key]: _old, ...rest } = pack.story;
  return { ...pack, story: (items.length ? { ...rest, [key]: items } : rest) as Story };
}

/** A fresh id that no entry in the list uses, such as `lore-3`. */
export function freshId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let n = 1; ; n++) if (!used.has(`${prefix}-${n}`)) return `${prefix}-${n}`;
}

import type { Pack, StudioChatChange, StudioEdit } from '@opencharacter/core/studio';
import { readStudioText, studioChangePath, writeStudioText } from './studio-text.ts';
import type { ChangeRecord } from './chat-turns.ts';

/** The chat's changes as change cards. A change without a place in the pack is dropped. */
export function changeRecords(changes: readonly StudioChatChange[]): ChangeRecord[] {
  return changes.flatMap(c => {
    const path = studioChangePath(c);
    return path ? [{ path, before: c.before, after: c.after, applied: true }] : [];
  });
}

export interface AppliedRecords {
  readonly pack: Pack;
  /** The records as they stand now: one the pack no longer matches keeps its old state and is marked stale. */
  readonly records: readonly ChangeRecord[];
}

/**
 * Writes each record's wanted value (after when applied, before when undone). A record is written only while its
 * place still holds the value it moves from: a later hand edit of the same place is never overwritten, the record
 * keeps its old state and comes back stale so the card can say the text changed since. A value the pack refuses is skipped the same way.
 */
export function applyRecords(pack: Pack, records: readonly ChangeRecord[]): AppliedRecords {
  let next = pack;
  const out = records.map((r): ChangeRecord => {
    const { stale: _stale, ...record } = r;
    const want = r.applied ? r.after : r.before;
    const from = r.applied ? r.before : r.after;
    const now = readStudioText(next, r.path);
    if (now === want) return record;
    const written = now === from ? writeStudioText(next, r.path, want) : null;
    if (!written) return { ...record, applied: !r.applied, stale: true };
    next = written;
    return record;
  });
  return { pack: next, records: out };
}

/** Records under one of the prefixes (a node's own places), such as episodes/ep2 or characters/seoha. */
export function recordsUnder(records: readonly ChangeRecord[], prefixes: readonly string[]): ChangeRecord[] {
  return records.filter(r => prefixes.some(p => r.path === p || r.path.startsWith(p + '/')));
}

/** The editor saves for going from one pack to the next: only the sections that changed, each with its previous value. */
export function packEdits(before: Pack, after: Pack): StudioEdit[] {
  const edits: StudioEdit[] = [];
  if (after.characters !== before.characters) edits.push({ section: 'characters', previous: before.characters, value: after.characters });
  if (after.story && before.story && after.story !== before.story) edits.push({ section: 'story', previous: before.story, value: after.story });
  if (after.lore !== before.lore) edits.push({ section: 'lore', previous: before.lore, value: after.lore });
  if ((after.aboutText ?? '') !== (before.aboutText ?? '')) edits.push({ section: 'about', previous: before.aboutText ?? '', value: after.aboutText ?? '' });
  if ((after.detailHtml ?? '') !== (before.detailHtml ?? '')) edits.push({ section: 'detailHtml', previous: before.detailHtml ?? '', value: after.detailHtml ?? '' });
  return edits;
}


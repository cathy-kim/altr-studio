import { countLabel, isProductionSpec, productionGaps, type Pack, type ProductionSpec } from '@opencharacter/core/studio';
import { canvasModel } from '../canvas/canvas-items.ts';
import { readStudioText, studioTextPaths } from './studio-text.ts';
import { getLocale, t } from '../../../../i18n/index.ts';
import type { SeedTurn, ThreadSummary } from '../chat/chat-model.ts';
import { episodeVersions } from './node-fields.ts';
import type { ChangeRecord } from './chat-turns.ts';
import { readPending, type PendingCreation } from './creation.ts';

/** One kept conversation of a work. The first input is its title. */
export interface StoredThread { readonly id: string; readonly updatedAt: number; readonly turns: readonly SeedTurn[] }
/** What the home's create run left for the work's first conversation. */
export interface CreationRecord {
  readonly text: string;
  readonly startedAt: number;
  readonly endedAt: number;
  /** Made with "ask before making": the first turn plans and asks. */
  readonly askFirst?: boolean;
  /** The production card's confirmed settings: the first turn checks the work against them and names the image slots. */
  readonly production?: ProductionSpec;
  /** Set while the work is still being made: what the work screen's create card goes on from. */
  readonly making?: PendingCreation;
}

const MAX_THREADS = 20;
const THREADS = (packId: string) => 'oc-studio-chat:' + packId;
const CREATED = (packId: string) => 'oc-studio-created:' + packId;
const DAY = 86_400_000;

function storage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
function readJson(key: string): unknown {
  try { return JSON.parse(storage()?.getItem(key) ?? 'null'); } catch { return null; }
}
function writeJson(key: string, value: unknown) {
  try { storage()?.setItem(key, JSON.stringify(value)); } catch { /* storage full or off: the conversation stays in memory */ }
}

const isThread = (v: unknown): v is StoredThread => typeof v === 'object' && v !== null
  && typeof (v as StoredThread).id === 'string' && typeof (v as StoredThread).updatedAt === 'number' && Array.isArray((v as StoredThread).turns);

/** Kept conversations of a work, newest first. */
export function loadThreads(packId: string): StoredThread[] {
  const raw = readJson(THREADS(packId));
  return Array.isArray(raw) ? raw.filter(isThread) : [];
}

/** Keeps a conversation (replacing one with the same id) and returns the list, newest first. Empty conversations are not kept. */
export function saveThread(packId: string, thread: StoredThread): StoredThread[] {
  const rest = loadThreads(packId).filter(x => x.id !== thread.id);
  const next = (thread.turns.length ? [thread, ...rest] : rest).slice(0, MAX_THREADS);
  writeJson(THREADS(packId), next);
  return next;
}

/** A conversation's title: its first request, past the opening turn that only says what the work is about (creationFallback). */
export const threadTitle = (thread: StoredThread) => (thread.turns.find(turn => !untimed(turn)) ?? thread.turns[0])?.input.join(' ') ?? '';

/** "지금", "어제", "N일 전" or the date, for the history list. */
export function threadWhen(updatedAt: number, now: number): string {
  const days = Math.floor((now - updatedAt) / DAY);
  if (days <= 0) return t('plugins-studio.v5Now');
  if (days === 1) return t('plugins-studio.v5Yesterday');
  return t('plugins-studio.v5DaysAgo', { count: days });
}

export function threadSummaries(threads: readonly StoredThread[], current: string, now: number): ThreadSummary[] {
  return threads.filter(x => x.id !== current).map(x => ({ id: x.id, title: threadTitle(x), when: threadWhen(x.updatedAt, now) }));
}

/** A fork keeps the turns up to and with the one it starts from. */
export function forkTurns(turns: readonly SeedTurn[], turnId: string): SeedTurn[] {
  const at = turns.findIndex(x => x.id === turnId);
  return at < 0 ? [...turns] : turns.slice(0, at + 1);
}

/** "/compact": the conversation keeps its last turns only. */
export const compactTurns = (turns: readonly SeedTurn[], keep = 2): SeedTurn[] => turns.slice(-keep);

export function rememberCreation(packId: string, record: CreationRecord) { writeJson(CREATED(packId), record); }

/**
 * The first turn of a work opened with no conversation and no create run on this device (a work from the sidebar or another
 * device): what the work is about stands for the request, and how long it took is unknown (startedAt equals endedAt, both 0).
 */
export function creationFallback(pack: Pack): CreationRecord {
  return { text: pack.manifest.tagline?.trim() || pack.manifest.name, startedAt: 0, endedAt: 0 };
}

/** A seed turn whose working time is not known (creationFallback). */
export const untimed = (turn: { readonly startedAt: number; readonly endedAt?: number | undefined }) => turn.startedAt === 0 && (turn.endedAt ?? 0) === 0;

export function creationOf(packId: string): CreationRecord | null {
  const raw = readJson(CREATED(packId));
  if (typeof raw !== 'object' || raw === null) return null;
  const { text, startedAt, endedAt, askFirst, production, making } = raw as Partial<CreationRecord>;
  if (typeof text !== 'string' || typeof startedAt !== 'number' || typeof endedAt !== 'number') return null;
  const pending = readPending(making);
  return { text, startedAt, endedAt, ...(askFirst === true ? { askFirst } : {}), ...(isProductionSpec(production) ? { production } : {}), ...(pending ? { making: pending } : {}) };
}

const MAX_ARTS = 4;

/**
 * The first turn of a new work: the writer's request, how long the create run worked, what it made
 * (flow, people, pictures), the pictures and a card of every text it wrote. The card is a record and cannot be undone.
 */
export function creationSeed(pack: Pack, record: CreationRecord, url: (path: string) => string): SeedTurn {
  const chat = pack.manifest.kind === 'character';
  const lead = pack.characters[0];
  const episodes = pack.story?.episodes ?? [];
  const endings = new Set((pack.story?.scenes ?? []).filter(s => (s.next?.length ?? 0) >= 2).flatMap(s => s.next ?? []));
  const endingCount = episodes.filter(e => e.sceneId && endings.has(e.sceneId)).length;
  const faces = lead?.expressions ? Object.values(lead.expressions) : [];
  const scenes = episodes.flatMap(e => episodeVersions(pack, e.id).slice(-1));
  const arts = (chat ? faces : scenes).slice(0, MAX_ARTS);
  const name = lead?.name ?? pack.manifest.name;
  const steps = chat
    ? [t('plugins-studio.v5StepCastVoice', { name }), t('plugins-studio.v5StepGreetingArcs'), ...(faces.length ? [t('plugins-studio.v5StepExpressions')] : [])]
    : [t('plugins-studio.v5StepFlowStory', { episodes: episodes.length - endingCount, endings: endingCount }), t('plugins-studio.v5StepCast', { name }),
      ...(scenes.length ? [t('plugins-studio.v5StepSceneImages')] : [])];
  const changes: ChangeRecord[] = studioTextPaths(pack).flatMap(path => {
    const after = readStudioText(pack, path);
    return after ? [{ path, before: '', after, applied: true }] : [];
  });
  return {
    id: 'create-' + pack.manifest.id, input: [record.text], steps, startedAt: record.startedAt, endedAt: record.endedAt,
    answer: [t('plugins-studio.v5IntroDone', { done: t(chat ? 'plugins-studio.v5IntroDoneChat' : 'plugins-studio.v5IntroDoneStory') }),
      ...(record.production ? productionNotes(pack, record.production, url) : [])].join('\n\n'),
    images: arts.map(url), changes, fixed: true,
  };
}

/**
 * What the first turn adds for a work made from the production card: where the work differs from the card's numbers
 * (the create run only follows them as instructions), and, when the writer chose to upload or fill in later, how many
 * picture slots wait on the canvas.
 */
export function productionNotes(pack: Pack, spec: ProductionSpec, url: (path: string) => string = path => path): string[] {
  const locale = getLocale();
  const gaps = productionGaps(spec, pack).map(g => t('plugins-studio.v5IntroGap', { label: countLabel(g.key, spec.format, locale), expected: g.expected, actual: g.actual }));
  // The slots are the empty picture tiles the canvas lays out for this work, so the number matches what the writer finds there.
  const slots = handFilled({ production: spec }) ? emptySlots(pack, url) : 0;
  return [
    ...(gaps.length ? [t('plugins-studio.v5IntroGaps', { gaps: gaps.join(', ') })] : []),
    ...(slots > 0 && spec.imageSource === 'upload' ? [t('plugins-studio.v5IntroImagesUpload', { count: slots })] : []),
    ...(slots > 0 && spec.imageSource === 'later' ? [t('plugins-studio.v5IntroImagesLater', { count: slots })] : []),
  ];
}

/** A work the writer chose to fill with their own pictures (upload) or later: its canvas lays out empty tiles. */
export const handFilled = (record: Pick<CreationRecord, 'production'> | null): boolean =>
  !!record?.production && record.production.imageSource !== 'ai';

/**
 * The empty picture tiles of a hand-filled work. An episode's picture falls back to its scene's background, so an empty
 * episode tile whose scene has its own background tile fills with that upload: it is not counted twice.
 */
function emptySlots(pack: Pack, url: (path: string) => string): number {
  const { items, targets } = canvasModel(pack, url, [], { slots: true });
  const backgroundTiles = new Set([...targets.values()].flatMap(target => (target.type === 'background' ? [target.id] : [])));
  return items.filter(item => {
    if (item.kind !== 'tile' || !item.empty) return false;
    const target = targets.get(item.id);
    if (target?.type !== 'episode') return true;
    const sceneId = pack.story?.episodes.find(e => e.id === target.id)?.sceneId;
    return !(sceneId && backgroundTiles.has(sceneId));
  }).length;
}

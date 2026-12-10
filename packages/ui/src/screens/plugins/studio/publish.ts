import type { Listing, Pack, PluginApi } from '@opencharacter/core/studio';
import { t } from '../../../i18n/index.ts';
import type { AuthorTools } from '../AuthorRegister.tsx';
import { packToFlow, type FlowGraph } from './state/flow-graph.ts';
import type { PublishValue, Visibility } from './state/publish-input.ts';
import type { PublishCheck, PublishOutcome } from './modals/PublishModal.tsx';
import type { WorkStatus } from './home/home-model.ts';

/** What the work screen knows about the work's market listing. */
export interface PublishState {
  readonly live: boolean;
  readonly visibility?: Visibility;
  /** The preview link: only for a work listed as unlisted or public. */
  readonly link?: string;
}
export const UNPUBLISHED: PublishState = { live: false };

/**
 * The link a reader opens to preview the work: the market's preview page with the work in the hash, the same page the
 * register screen's QR code opens. Private works and builds without a public market origin have none.
 */
export function workLink(base: string | null | undefined, pack: Pack, visibility: Visibility, command: string): string | undefined {
  if (!base || visibility === 'private') return undefined;
  const url = new URL(base);
  url.hash = new URLSearchParams({ id: pack.manifest.id, name: pack.manifest.name, command, version: pack.manifest.version }).toString();
  return url.href;
}

/**
 * Publishes the work through the existing author register path (the same manifest the register screen builds),
 * with the title, listing, price and rating picked in the publish modal. Consent is the modal's checked box only.
 * Resolves the preview link when the listing allows one.
 */
export async function publishWork(api: PluginApi, tools: Pick<AuthorTools, 'packCommand' | 'packMarketLicense'>, pack: Pack, value: PublishValue): Promise<PublishOutcome> {
  if (!api.author) throw new Error('author');
  const m = pack.manifest;
  const command = await tools.packCommand(m.id);
  const adult = value.rating === '19';
  const manifest = {
    manifestVersion: 1, id: m.id, version: m.version, name: value.title, command, originConfirmed: true,
    contains: { skills: [], mcp: [] }, chat: true, runs_on: ['desktop'], tools: [],
    author: { id: m.creator, name: m.creator }, license: tools.packMarketLicense(m.license) ?? 'personal',
    price: value.price, listing: value.listing,
    permissions: { fs: { read: [], write: [] }, net: [], accounts: [], cost: 'subscription', adult },
  };
  // The bundle the market receives is read from the pack, so the rating is saved first. A failed or canceled register
  // (seller check closed, server refusal) puts the previous rating back so the pack does not keep an unpublished change.
  await saveRating(api, pack, value.rating);
  // Genres stay saved even when the register below fails: the next publish starts with them picked.
  await saveGenres(api, pack, value.genres);
  let result: Awaited<ReturnType<typeof api.author.register>>;
  try {
    // The market lists the work under the signed-in account (authorFromAccount); the modal already took the adult consent for 19.
    result = await api.author.register({ manifest, localPackId: m.id, originConfirmed: true, licenseConfirmed: true, authorFromAccount: true, ...(adult ? { adultConfirmed: true } : {}) });
  } catch (error) {
    if (api.editor && value.rating !== m.rating) await api.editor.save(m.id, { section: 'rating', previous: value.rating, value: m.rating }).catch(() => undefined);
    throw error;
  }
  // A listing held for review is not public yet, so it has no link to hand out.
  if (result.status === 'pending_review') return {};
  const base = await api.draftPreviewUrl?.().catch(() => null);
  const link = workLink(base, pack, value.listing.visibility, command);
  return link ? { link } : {};
}

/** The age rating lives in the pack (rating section), so the bundle the market receives carries it. Saves only a change. */
export async function saveRating(api: PluginApi, pack: Pack, rating: PublishValue['rating']): Promise<void> {
  if (api.editor && rating !== pack.manifest.rating) await api.editor.save(pack.manifest.id, { section: 'rating', previous: pack.manifest.rating, value: rating });
}

/** The genres live in the pack (manifest.genres), so the bundle the market receives carries them. Saves only a change. */
export async function saveGenres(api: PluginApi, pack: Pack, genres: PublishValue['genres']): Promise<void> {
  const previous = pack.manifest.genres ?? [];
  const same = previous.length === genres.length && previous.every((genre, i) => genre === genres[i]);
  if (api.editor && !same) await api.editor.save(pack.manifest.id, { section: 'genres', previous: [...previous], value: [...genres] });
}

/**
 * Reads whether the work is already on the market: the author's own works list must name it (a bundled or store pack
 * with the same id is someone else's listing), then the listing tells its visibility.
 */
export async function readPublishState(api: PluginApi, tools: Pick<AuthorTools, 'packCommand'> | undefined, pack: Pack, period: string): Promise<PublishState> {
  const summary = await api.authorSummary?.(period).catch(() => undefined);
  if (!summary?.works.some(work => work.id === pack.manifest.id)) return UNPUBLISHED;
  const listing: Listing | undefined = await api.detail(pack.manifest.id).catch(() => undefined);
  const visibility: Visibility = listing?.listing?.visibility ?? 'public';
  const [base, command] = await Promise.all([
    api.draftPreviewUrl?.().catch(() => null) ?? null,
    tools ? tools.packCommand(pack.manifest.id) : Promise.resolve(listing?.command ?? ''),
  ]);
  const link = workLink(base, pack, visibility, command);
  return { live: true, visibility, ...(link ? { link } : {}) };
}

/**
 * The home sidebar status of each work: a work on the author's own works list is published, or selling when its
 * listing has a price. Works not listed (or a market that cannot be reached) stay drafts.
 */
export async function workStatuses(api: Pick<PluginApi, 'authorSummary' | 'detail'>, ids: readonly string[], period: string): Promise<Record<string, WorkStatus>> {
  const summary = await api.authorSummary?.(period).catch(() => undefined);
  const mine = new Set(summary?.works.map(work => work.id) ?? []);
  const listed = ids.filter(id => mine.has(id));
  const statuses = await Promise.all(listed.map(async id => {
    const listing: Listing | undefined = await api.detail(id).catch(() => undefined);
    const status: WorkStatus = listing?.price && listing.price.mode !== 'free' ? 'selling' : 'published';
    return [id, status] as const;
  }));
  return Object.fromEntries(statuses);
}

function storyFlowOk(graph: FlowGraph): boolean {
  const episodes = graph.nodes.filter(n => n.kind === 'episode' || n.kind === 'ending');
  if (!episodes.some(n => n.kind === 'ending')) return false;
  const linked = new Set(graph.edges.flatMap(e => [e.from, e.to]));
  return episodes.length === 1 || episodes.every(n => linked.has(n.id));
}

/** The publish checklist: cover and tagline, the story line with its endings (or the chat greeting and stages), and the preview. */
export function publishChecks(pack: Pack, previewed: boolean): PublishCheck[] {
  const cover = { id: 'cover', label: t('plugins-studio.v5CheckCoverIntro'), ok: Boolean(pack.manifest.cover && pack.manifest.tagline?.trim()) };
  const graph = packToFlow(pack);
  const shape = graph.kind === 'chat' ? chatCheck(pack, graph) : {
    id: 'flow', ok: storyFlowOk(graph),
    // Count the main-line episodes only: the endings are named apart, as the flow tab shows them.
    label: t('plugins-studio.v5CheckStoryFlow', { episodes: graph.nodes.filter(n => n.kind === 'episode').length, endings: graph.nodes.filter(n => n.kind === 'ending').length }),
  };
  return [cover, shape, { id: 'previewed', label: t('plugins-studio.v5CheckPreviewed'), ok: previewed, preview: true }];
}

function chatCheck(pack: Pack, graph: FlowGraph): PublishCheck {
  const lead = pack.characters[0];
  const count = graph.nodes.filter(n => n.kind === 'stage').length;
  return { id: 'arcs', label: t('plugins-studio.v5CheckChatArcs', { count }), ok: Boolean(lead?.greeting?.trim()) && count > 0 };
}

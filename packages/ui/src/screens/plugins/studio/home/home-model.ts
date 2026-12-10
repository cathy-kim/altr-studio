import { suggestProduction, type ProductionFormat, type ProductionSpec } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import type { HomeIconName } from './HomeIcons.tsx';

/** What the home composer can make. 'auto' lets the model decide from the sentence. */
export type StudioKind = 'chat' | 'story' | 'vn' | 'world';
export type KindChoice = StudioKind | 'auto';
export const STUDIO_KINDS: readonly StudioKind[] = ['chat', 'story', 'vn', 'world'];

interface KindMeta { readonly icon: HomeIconName; readonly label: string; readonly about: string; readonly has: string }
const KIND_META: Record<StudioKind, KindMeta> = {
  chat: { icon: 'message-square', label: 'plugins-studio.v5KindCharChat', about: 'plugins-studio.v5KindCharChatAbout', has: 'plugins-studio.v5KindCharChatHas' },
  story: { icon: 'book-open-text', label: 'plugins-studio.v5KindStory', about: 'plugins-studio.v5KindStoryAbout', has: 'plugins-studio.v5KindStoryHas' },
  vn: { icon: 'image', label: 'plugins-studio.v5KindVn', about: 'plugins-studio.v5KindVnAbout', has: 'plugins-studio.v5KindVnHas' },
  world: { icon: 'globe', label: 'plugins-studio.v5KindWorld', about: 'plugins-studio.v5KindWorldAbout', has: 'plugins-studio.v5KindWorldHas' },
};
export const kindIcon = (kind: StudioKind): HomeIconName => KIND_META[kind].icon;
export const kindAbout = (kind: StudioKind) => t(KIND_META[kind].about);
export const kindHas = (kind: StudioKind) => t(KIND_META[kind].has);
export function kindLabel(kind: KindChoice) {
  if (kind === 'auto') return t('plugins-studio.v5KindAuto');
  return t(KIND_META[kind].label);
}

/** One example from example-packs or bundled-packs: following it puts its recipe in the composer. */
export interface HomeExample {
  readonly id: string;
  readonly title: string;
  readonly kind: StudioKind;
  /** Episodes for a story or visual novel, expressions for a character chat, places for a world. */
  readonly count?: number;
  readonly image?: string;
  /** CSS object-position for the cover crop, such as "center 22%". */
  readonly imagePosition?: string;
  readonly recipe: string;
}

export function exampleMeta(example: HomeExample) {
  const kind = kindLabel(example.kind);
  if (example.count === undefined) return kind;
  const params = { kind, count: example.count };
  if (example.kind === 'chat') return t('plugins-studio.v5MetaExpressions', params);
  if (example.kind === 'world') return t('plugins-studio.v5MetaPlaces', params);
  return t('plugins-studio.v5MetaEpisodes', params);
}

export type ExampleFilter = StudioKind | 'all';
export const EXAMPLE_FILTERS: readonly ExampleFilter[] = ['all', ...STUDIO_KINDS];
export function filterExamples(examples: readonly HomeExample[], filter: ExampleFilter) {
  if (filter === 'all') return examples;
  return examples.filter(example => example.kind === filter);
}

const KIND_SEED: Record<StudioKind, string> = {
  chat: 'plugins-studio.v5KindSeedChat', story: 'plugins-studio.v5KindSeedStory', vn: 'plugins-studio.v5KindSeedVn', world: 'plugins-studio.v5KindSeedWorld',
};

/**
 * The sentence a kind card puts in the composer: the recipe of the first example of that kind, or the kind's own
 * sample sentence when no example pack of that kind is installed.
 */
export function kindSeed(examples: readonly HomeExample[], kind: StudioKind): string {
  return examples.find(example => example.kind === kind)?.recipe ?? t(KIND_SEED[kind]);
}

/** 'making': made empty from the home and still being filled in the work screen. */
export type WorkStatus = 'draft' | 'published' | 'selling' | 'making';
export interface HomeWork {
  readonly id: string;
  readonly title: string;
  readonly kind: StudioKind;
  readonly status: WorkStatus;
  readonly cover?: string;
}
const STATUS_LABEL: Record<WorkStatus, string> = {
  draft: 'plugins-studio.statusDraft', published: 'plugins-studio.v5Published', selling: 'plugins-studio.statusOnSale', making: 'plugins-studio.v5Making',
};
export const workMeta = (work: HomeWork) => t('plugins-studio.v5WorkMeta', { kind: kindLabel(work.kind), status: t(STATUS_LABEL[work.status]) });

export interface HomeAttachment { readonly id: string; readonly label: string }

/** What the home composer hands to studio create. */
export interface CreateRequest {
  readonly text: string;
  readonly kind: KindChoice;
  /** Ask clarifying questions before making anything. */
  readonly askFirst: boolean;
  readonly provider: string;
  readonly exampleId?: string;
  /** An existing work to build in; absent starts a new work. */
  readonly baseWorkId?: string;
  readonly references: readonly HomeAttachment[];
  /** An art style read from the example packs' scenes. */
  readonly artStyle?: string;
  /** Answers to the questions asked before making ("ask before making"), as "question: answer" notes. */
  readonly answers?: readonly HomeAnswer[];
  /** Production settings the writer confirmed on the card right after sending. */
  readonly production?: ProductionSpec;
}

/** One answered question of "ask before making". */
export interface HomeAnswer { readonly question: string; readonly answer: string }

/** A question the home asks before making; an option may also set the kind. */
export interface HomeQuestion {
  readonly key: 'kind' | 'length' | 'tone';
  readonly title: string;
  readonly options: readonly { readonly label: string; readonly desc?: string; readonly kind?: StudioKind }[];
}

/**
 * What "ask before making" asks before anything is made: the kind when it is still automatic, how much to make first
 * and the tone. The first option of each is the recommended one, which skipping takes.
 */
export function askQuestions(request: CreateRequest): HomeQuestion[] {
  const kind: HomeQuestion[] = request.kind === 'auto'
    ? [{ key: 'kind', title: t('plugins-studio.v5AskKind'), options: STUDIO_KINDS.map(k => ({ label: kindLabel(k), desc: kindAbout(k), kind: k })) }]
    : [];
  return [...kind,
    { key: 'length', title: t('plugins-studio.v5AskLength'), options: [
      { label: t('plugins-studio.v5AskLengthShort'), desc: t('plugins-studio.v5AskLengthShortDesc') },
      { label: t('plugins-studio.v5AskLengthLong'), desc: t('plugins-studio.v5AskLengthLongDesc') }] },
    { key: 'tone', title: t('plugins-studio.v5AskTone'), options: [
      { label: t('plugins-studio.v5AskToneCalm'), desc: t('plugins-studio.v5AskToneCalmDesc') },
      { label: t('plugins-studio.v5AskToneLight'), desc: t('plugins-studio.v5AskToneLightDesc') }] },
  ];
}

/** The request with the picked options: a kind answer sets the kind, the others travel as notes for the create run. */
export function withAnswers(request: CreateRequest, questions: readonly HomeQuestion[], picked: readonly number[]): CreateRequest {
  let kind = request.kind;
  const answers: HomeAnswer[] = [];
  questions.forEach((question, i) => {
    const option = question.options[picked[i] ?? 0] ?? question.options[0];
    if (!option) return;
    if (option.kind) kind = option.kind;
    else answers.push({ question: question.title, answer: option.label });
  });
  return { ...request, kind, answers };
}

const FORMAT_OF: Partial<Record<StudioKind, ProductionFormat>> = { chat: 'character', story: 'story', vn: 'vn' };
const KIND_OF: Record<ProductionFormat, StudioKind> = { character: 'chat', story: 'story', vn: 'vn' };

/** A world has no production card (there is no world pack kind); every other request gets one before making. */
export const needsProduction = (request: CreateRequest): boolean => request.kind !== 'world';

/** The card's first values: the picked kind's format, or the one the sentence names, with the sentence's genre suggestions. */
export function productionFor(request: CreateRequest): ProductionSpec {
  const workKind = request.kind === 'auto' ? undefined : FORMAT_OF[request.kind];
  return suggestProduction({ text: request.text, workKind });
}

/** The request with the confirmed settings: the card's format decides the kind. */
export const withProduction = (request: CreateRequest, production: ProductionSpec): CreateRequest =>
  ({ ...request, kind: KIND_OF[production.format], production });

export interface HomeDraft {
  readonly text: string;
  readonly kind: KindChoice;
  readonly from: HomeExample | null;
  readonly askFirst: boolean;
  readonly baseWorkId: string | null;
  readonly references: readonly HomeAttachment[];
  readonly artStyle: string | null;
}
/** The sidebar credits from a wallet read: null when the wallet server could not be reached (shown as offline). */
export const walletCredits = (wallet: { readonly balance: number; readonly remoteUnavailable?: true }): number | null =>
  wallet.remoteUnavailable ? null : wallet.balance;

export const EMPTY_DRAFT: HomeDraft = { text: '', kind: 'auto', from: null, askFirst: false, baseWorkId: null, references: [], artStyle: null };

/** The kind the composer shows: a followed example decides it, otherwise the picked kind. */
export const draftKind = (draft: HomeDraft): KindChoice => draft.from?.kind ?? draft.kind;

/** Builds the create request, or null while there is nothing to send. */
export function createRequest(draft: HomeDraft, provider: string): CreateRequest | null {
  const text = draft.text.trim();
  if (!text) return null;
  return {
    text, kind: draftKind(draft), askFirst: draft.askFirst, provider, references: draft.references,
    ...(draft.from ? { exampleId: draft.from.id } : {}),
    ...(draft.baseWorkId ? { baseWorkId: draft.baseWorkId } : {}),
    ...(draft.artStyle ? { artStyle: draft.artStyle } : {}),
  };
}

/** Subscription rows of the welcome popup in the mockup's order (Claude, ChatGPT), then the picked one if it is another. */
const WELCOME_PROVIDERS: readonly string[] = ['claude', 'chatgpt'];
export function welcomeRows<T extends { readonly id: string }>(subscriptions: readonly T[], provider: string): { main: T[]; more: T[] } {
  const rank = (id: string) => { const at = WELCOME_PROVIDERS.indexOf(id); return at < 0 ? WELCOME_PROVIDERS.length : at; };
  const shown = (s: T) => WELCOME_PROVIDERS.includes(s.id) || s.id === provider;
  const main = subscriptions.filter(shown).sort((a, b) => rank(a.id) - rank(b.id));
  return { main, more: subscriptions.filter(s => !shown(s)) };
}

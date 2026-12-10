import type { DraftInput } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { needsProduction, productionFor, STUDIO_KINDS, type CreateRequest, type HomeAnswer, type KindChoice, type StudioKind } from '../home/home-model.ts';
import { draftFromRequest } from '../studio-model.ts';
import type { CreationRecord } from './chat-threads.ts';

/**
 * What a create run still needs while its work is being made. The work is made empty first so the work screen opens
 * at once; the questions, the production card and the draft run follow there, in the chat panel.
 */
export interface PendingCreation {
  readonly kind: KindChoice;
  readonly provider: string;
  readonly askFirst: boolean;
  readonly artStyle?: string;
  /** The reference notes picked on the home, as text: the draft run reads them like the create run did. */
  readonly references: readonly string[];
  /** Answers to "ask before making", once given. */
  readonly answers?: readonly HomeAnswer[];
  /** The draft run started once: reopening the work offers to go on instead of starting again by itself. */
  readonly started?: boolean;
}

/** The stage the chat panel's create card shows: the questions, the production card, or the plan and its steps. */
export type CreationStage = 'ask' | 'production' | 'run';

const KIND_OF_FORMAT = { character: 'chat', story: 'story', vn: 'vn' } as const;
/** Reference notes kept with the record are cut to this many characters in all (the draft lore keeps fewer). */
const MAX_REFERENCE_CHARS = 20_000;

/** The request the record stands for: what the home sent, with the answers and the confirmed production settings. */
export function requestOf(record: CreationRecord & { readonly making: PendingCreation }): CreateRequest {
  const { making } = record;
  return {
    text: record.text, kind: making.kind, askFirst: making.askFirst, provider: making.provider, references: [],
    ...(making.artStyle ? { artStyle: making.artStyle } : {}),
    ...(making.answers ? { answers: making.answers } : {}),
    ...(record.production ? { production: record.production } : {}),
  };
}

/**
 * Starting a new work from the home: the empty work to make now (no model, so it is quick) and the record the work
 * screen goes on from. The empty work takes the kind the production card will suggest first, so the flow tab already
 * holds the final shape; a format changed on the card rebuilds it when the draft fills it. The record keeps the kind
 * the home sent, so "ask before making" still asks the kind when it was left to the AI.
 */
export function startCreation(request: CreateRequest, references: readonly string[], now: number): { readonly draft: DraftInput; readonly record: CreationRecord } {
  const provisional: KindChoice = needsProduction(request) && request.kind === 'auto' ? KIND_OF_FORMAT[productionFor(request).format] : request.kind;
  const draft = draftFromRequest({ ...request, kind: provisional, provider: '' });
  let left = MAX_REFERENCE_CHARS;
  const kept = references.flatMap(text => {
    const part = text.slice(0, Math.max(0, left));
    left -= part.length;
    return part ? [part] : [];
  });
  const making: PendingCreation = {
    kind: request.kind, provider: request.provider, askFirst: request.askFirst, references: kept,
    ...(request.artStyle ? { artStyle: request.artStyle } : {}),
    ...(request.answers ? { answers: request.answers } : {}),
  };
  return { draft, record: { text: request.text, startedAt: now, endedAt: now, ...(request.production ? { production: request.production } : {}), making } };
}

/** Where a work being made stands: questions first when asked for, then the production card (not for a world), then the run. */
export function creationStage(record: CreationRecord & { readonly making: PendingCreation }): CreationStage {
  if (record.making.askFirst && !record.making.answers) return 'ask';
  if (needsProduction(requestOf(record)) && !record.production) return 'production';
  return 'run';
}

/** The draft input the run fills the work with: the confirmed request with the selected model. */
export function fillInput(record: CreationRecord & { readonly making: PendingCreation }, provider: string): DraftInput {
  return draftFromRequest({ ...requestOf(record), provider }, { references: record.making.references });
}

/** The steps the plan card lists: the empty work is the first and is already done when the work screen opens. */
export function creationSteps(kind: KindChoice): readonly string[] {
  return [
    t('plugins-studio.v5MakeStepFrame'),
    t(kind === 'chat' ? 'plugins-studio.v5MakeStepChat' : 'plugins-studio.v5MakeStepStory'),
    t('plugins-studio.v5MakeStepCheck'),
    t('plugins-studio.v5MakeStepPreview'),
  ];
}

const isKind = (value: unknown): value is KindChoice => value === 'auto' || STUDIO_KINDS.includes(value as StudioKind);
const isAnswer = (value: unknown): value is HomeAnswer => typeof value === 'object' && value !== null
  && typeof (value as HomeAnswer).question === 'string' && typeof (value as HomeAnswer).answer === 'string';

/** The pending part of a stored record, or undefined when it is missing or not readable. */
export function readPending(raw: unknown): PendingCreation | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const value = raw as Partial<PendingCreation>;
  if (!isKind(value.kind) || typeof value.provider !== 'string' || typeof value.askFirst !== 'boolean') return undefined;
  const references = Array.isArray(value.references) ? value.references.filter((r): r is string => typeof r === 'string') : [];
  const answers = Array.isArray(value.answers) ? value.answers.filter(isAnswer) : undefined;
  return {
    kind: value.kind, provider: value.provider, askFirst: value.askFirst, references,
    ...(typeof value.artStyle === 'string' && value.artStyle ? { artStyle: value.artStyle } : {}),
    ...(answers && Array.isArray(value.answers) ? { answers } : {}),
    ...(value.started === true ? { started: true } : {}),
  };
}

/** A record of a work still being made. */
export const isMaking = (record: CreationRecord | null): record is CreationRecord & { readonly making: PendingCreation } =>
  !!record?.making;

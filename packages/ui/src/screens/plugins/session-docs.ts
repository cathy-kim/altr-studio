import { LOCALES, t } from '../../i18n/index.ts';
import '../../i18n/messages/everyLocale.ts';
/**
 * 작업 대화의 문서 모델. 문서는 실행 결과 글을 문단(블록)으로 나눈 것이고, 고친 내용·기록(버전)·AI 제안은
 * 이 기기에만 저장한다. 작품(팩)은 '작품에 반영' 을 눌러야만 바뀐다.
 */
export type DocBlockType = 'p' | 'h' | 'd' | 'q';
export interface DocBlock { id: string; text: string; type?: DocBlockType }
const noteKeys = {
  draft: 'everyLocale.docNote.firstDraft', manual: 'everyLocale.docNote.editedManually',
  duplicate: 'everyLocale.docNote.duplicateParagraph', delete: 'everyLocale.docNote.deleteParagraph',
  proposal: 'everyLocale.docNote.appliedAiSuggestion',
} as const;
type VersionNote = string | { kind: keyof typeof noteKeys } | { kind: 'restore'; version: number };
export interface DocVersion { n: number; at: number; note: VersionNote; blocks: DocBlock[] }
export interface DocState {
  next: number;
  blocks: DocBlock[];
  versions: DocVersion[];
  /** 블록 id → AI 가 제안한 새 문단. 적용하거나 버리기 전에는 blocks 가 그대로다. */
  proposals: Record<string, string>;
}

const MAX_VERSIONS = 30;

const legacyNoteKeys = new Map(Object.values(noteKeys).flatMap(key =>
  LOCALES.map(locale => [t(key, {}, locale), key] as const)));

export function versionNote(note: VersionNote): string {
  if (typeof note === 'string') {
    const key = legacyNoteKeys.get(note);
    if (key) return t(key);
    const digits = note.match(/\d+/u)?.[0];
    if (digits && LOCALES.some(locale => t('everyLocale.docNote.restored', { n: digits }, locale) === note)) {
      return t('everyLocale.docNote.restored', { n: digits });
    }
    return note;
  }
  if (note?.kind === 'restore') return t('everyLocale.docNote.restored', { n: note.version });
  return note && Object.hasOwn(noteKeys, note.kind) ? t(noteKeys[note.kind]) : '';
}

export function splitParagraphs(text: string): string[] {
  return text.replace(/\r\n/g, '\n').split(/\n{2,}/u).map(part => part.trim()).filter(Boolean);
}

export function blocksText(blocks: DocBlock[]): string {
  return blocks.map(block => block.text).join('\n\n');
}

export function docKey(projectId: string, cardId: string): string {
  return `oc-studio-doc:${projectId || '_'}:${cardId}`;
}

export function initialDoc(text: string, now = Date.now()): DocState {
  const parts = splitParagraphs(text);
  const blocks = (parts.length ? parts : ['']).map((part, index) => ({ id: 'b' + (index + 1), text: part }));
  return { next: blocks.length + 1, blocks, versions: [{ n: 1, at: now, note: { kind: 'draft' }, blocks }], proposals: {} };
}

function validBlock(value: unknown): value is DocBlock {
  if (!value || typeof value !== 'object') return false;
  const block = value as Partial<DocBlock>;
  return typeof block.id === 'string' && typeof block.text === 'string';
}

/** 저장된 문서가 있을 때만 돌려준다. 고치거나 가리킨 적이 없는 카드는 undefined 다. */
export function storedDoc(projectId: string, cardId: string): DocState | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(docKey(projectId, cardId)) ?? 'null') as Partial<DocState> | null;
    if (raw && Array.isArray(raw.blocks) && raw.blocks.every(validBlock) && raw.blocks.length && Array.isArray(raw.versions)) {
      const proposals: Record<string, string> = {};
      for (const [id, value] of Object.entries(raw.proposals ?? {})) {
        if (typeof value === 'string' && raw.blocks.some(block => block.id === id)) proposals[id] = value;
      }
      return { next: typeof raw.next === 'number' ? raw.next : raw.blocks.length + 1, blocks: raw.blocks,
        versions: raw.versions.filter(v => v && typeof v.n === 'number' && Array.isArray(v.blocks)), proposals };
    }
  } catch { /* 저장본이 깨졌으면 결과 글에서 다시 시작한다 */ }
  return undefined;
}

export function readDoc(projectId: string, cardId: string, text: string): DocState {
  return storedDoc(projectId, cardId) ?? initialDoc(text);
}

export function writeDoc(projectId: string, cardId: string, state: DocState): void {
  try { localStorage.setItem(docKey(projectId, cardId), JSON.stringify(state)); } catch { /* 저장 공간이 없어도 화면은 이어 간다 */ }
}

export function currentVersion(state: DocState): number {
  return state.versions.at(-1)?.n ?? 1;
}

/** 글이 마지막 기록과 달라졌을 때만 새 버전을 남긴다. */
export function commitBlocks(state: DocState, blocks: DocBlock[], note: VersionNote, now = Date.now()): DocState {
  const last = state.versions.at(-1);
  const proposals = Object.fromEntries(Object.entries(state.proposals).filter(([id]) => blocks.some(block => block.id === id)));
  if (last && JSON.stringify(last.blocks) === JSON.stringify(blocks)) return { ...state, blocks, proposals };
  const versions = [...state.versions, { n: currentVersion(state) + 1, at: now, note, blocks }].slice(-MAX_VERSIONS);
  return { ...state, blocks, versions, proposals };
}

export function addBlockAfter(state: DocState, afterId: string | undefined, text = '', type?: DocBlockType): { state: DocState; id: string } {
  const id = 'b' + state.next;
  const block: DocBlock = { id, text, ...(type && { type }) };
  const index = afterId ? state.blocks.findIndex(item => item.id === afterId) : state.blocks.length - 1;
  const blocks = [...state.blocks.slice(0, index + 1), block, ...state.blocks.slice(index + 1)];
  return { state: { ...state, next: state.next + 1, blocks }, id };
}

export function removeBlock(state: DocState, id: string): DocState {
  const blocks = state.blocks.filter(block => block.id !== id);
  return { ...state, blocks: blocks.length ? blocks : [{ id: 'b' + state.next, text: '' }], next: state.next + 1 };
}

export function setProposal(state: DocState, id: string, text: string): DocState {
  if (!state.blocks.some(block => block.id === id)) return state;
  return { ...state, proposals: { ...state.proposals, [id]: text.trim() } };
}

export function dropProposal(state: DocState, id: string): DocState {
  const { [id]: _dropped, ...proposals } = state.proposals;
  return { ...state, proposals };
}

/** 제안을 적용하면 문단 글이 바뀌고 새 버전이 남는다. 버리면 아무것도 바뀌지 않는다. */
export function applyProposal(state: DocState, id: string, now = Date.now()): DocState {
  const proposed = state.proposals[id];
  if (proposed === undefined) return state;
  const blocks = state.blocks.map(block => block.id === id ? { ...block, text: proposed } : block);
  return commitBlocks(dropProposal(state, id), blocks, { kind: 'proposal' }, now);
}

export function restoreVersion(state: DocState, n: number, now = Date.now()): DocState {
  const version = state.versions.find(item => item.n === n);
  if (!version) return state;
  return commitBlocks({ ...state, proposals: {} }, version.blocks, { kind: 'restore', version: n }, now);
}

/** 문단 하나만 고치는 요청에서는 답 전체가 새 문단이고, 문서 전체 요청에서는 문단 수가 같을 때만 문단마다 맞춘다. */
export function proposalsFromReply(reply: string, blockIds: string[]): { matched: Record<string, string>; whole?: string } {
  const text = reply.trim();
  if (!text) return { matched: {} };
  if (blockIds.length === 1) return { matched: { [blockIds[0]!]: text } };
  const parts = splitParagraphs(text);
  if (parts.length === blockIds.length) return { matched: Object.fromEntries(blockIds.map((id, index) => [id, parts[index]!])) };
  return { matched: {}, whole: text };
}

export function ageLabel(at: number, locale: import('@opencharacter/core/studio').Locale, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return t('plugins-runs.justNow');
  if (locale !== 'ko') {
    const time = new Intl.RelativeTimeFormat(locale);
    const hours = Math.round(minutes / 60);
    if (minutes < 60) return time.format(-minutes, 'minute');
    return hours < 24 ? time.format(-hours, 'hour') : time.format(-Math.round(hours / 24), 'day');
  }
  if (minutes < 60) return t('plugins-runs.othersessiondocs', { minutes });
  const hours = Math.round(minutes / 60);
  return hours < 24 ? t('plugins-runs.othersessiondocsLabel', { hours }) : t('plugins-runs.othersessiondocsLabelLabel', { value: Math.round(hours / 24) });
}

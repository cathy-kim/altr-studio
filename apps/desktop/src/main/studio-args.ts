import {
  CharacterSchema, LoreEntrySchema, MAX_ABOUT_BYTES, MAX_DETAIL_HTML_BYTES, MAX_STUDIO_PLAY_TURNS, PackGenresSchema, PackManifestSchema, ProviderIdSchema, RatingSchema,
  STUDIO_CHAT_DEPTHS, StorySchema, StudioLayoutSchema,
} from '@opencharacter/core/studio';

// Studio 요청의 인자 모양. 창(IPC, plugins-ipc.ts)과 다른 요청 통로가 같은 검사를 쓴다.
// 모양이 맞지 않으면 편집기까지 가지 않는다. 내용(권한·등급)은 편집기와 원격 관문이 따로 본다.

/** 인자 문자열 하나의 상한. */
export const MAX_TEXT_ARG = 64 * 1024;

/** 모양을 검사하는 Studio 메서드. 본 앱의 원격 Studio 계약과 같은 목록이다(본 앱이 타입으로 묶는다). */
export type StudioArgsMethod =
  | 'studioAccess' | 'studioSave' | 'studioAssets' | 'studioCreate' | 'studioRevise' | 'studioLayoutGet' | 'studioLayoutSet'
  | 'studioPreviewRun' | 'studioPreviewCancel' | 'studioBundle' | 'studioChat' | 'studioChatCancel' | 'studioSnapshots' | 'studioSnapshotRestore';

type Check = (value: unknown) => boolean;
const parses = (schema: { safeParse(value: unknown): { success: boolean } }): Check => value => schema.safeParse(value).success;
const text = (max: number, min = 0): Check => value => typeof value === 'string' && value.length >= min && value.length <= max;
const optional = (check: Check): Check => value => value === undefined || check(value);
const listOf = (item: Check, max: number): Check => value => Array.isArray(value) && value.length <= max && value.every(item);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 모르는 필드 없이 각 필드가 맞는 객체. */
const shape = (fields: Record<string, Check>): Check => value => isRecord(value)
  && Object.keys(value).every(key => Object.hasOwn(fields, key))
  && Object.entries(fields).every(([key, check]) => check(value[key]));
const intIn = (min: number, max: number): Check => value => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

const packId = parses(PackManifestSchema.shape.id);
const itemId = text(128, 1);
const provider = parses(ProviderIdSchema);
const MAX_STUDIO_LIST = 2000;

function studioEditOk(value: unknown): boolean {
  if (!isRecord(value) || Object.keys(value).length !== 3) return false;
  const pair = (check: Check) => check(value.previous) && check(value.value);
  switch (value.section) {
    case 'characters': return pair(listOf(parses(CharacterSchema), MAX_STUDIO_LIST));
    case 'lore': return pair(listOf(parses(LoreEntrySchema), MAX_STUDIO_LIST));
    case 'story': return pair(parses(StorySchema));
    case 'rating': return pair(parses(RatingSchema));
    // 장르를 정하기 전 팩은 빈 배열이다(빈 value 는 장르 칸을 지운다: 버전 기록 되돌리기). 값이 있으면 1~2개, 겹침 없이.
    case 'genres': return pair(value => (Array.isArray(value) && value.length === 0) || parses(PackGenresSchema)(value));
    case 'cover': return pair(text(1024));
    case 'about': return pair(value => typeof value === 'string' && new TextEncoder().encode(value).byteLength <= MAX_ABOUT_BYTES);
    case 'detailHtml': return pair(value => typeof value === 'string' && new TextEncoder().encode(value).byteLength <= MAX_DETAIL_HTML_BYTES);
    default: return false;
  }
}

const draftInputOk = shape({
  name: text(MAX_TEXT_ARG), kind: value => value === 'character' || value === 'story', genre: text(MAX_TEXT_ARG), role: text(MAX_TEXT_ARG),
  persona: text(MAX_TEXT_ARG), lore: text(MAX_TEXT_ARG), speech: optional(text(MAX_TEXT_ARG)), provider: optional(provider),
  rating: optional(parses(RatingSchema)), refs: optional(listOf(itemId, 16)), exampleCount: optional(intIn(0, 6)),
  autoPreview: optional(value => typeof value === 'boolean'),
});
const messagesOk = listOf(shape({ role: value => value === 'user' || value === 'assistant', content: text(MAX_TEXT_ARG) }), 200);
// reader: 미리보기 대화(작가가 직접 말 걸기) 한 줄.
const playInputOk = shape({ runId: itemId, packId, provider, characterId: optional(itemId), maxTurns: intIn(1, MAX_STUDIO_PLAY_TURNS), reader: optional(text(MAX_TEXT_ARG, 1)) });
const chatInputOk = shape({
  runId: itemId, packId, provider, input: listOf(text(MAX_TEXT_ARG), 32), context: listOf(text(256), 64), plan: value => typeof value === 'boolean',
  depth: optional(value => (STUDIO_CHAT_DEPTHS as readonly unknown[]).includes(value)),
});

const STUDIO_ARGS: Record<StudioArgsMethod, readonly Check[]> = {
  studioAccess: [packId],
  studioSave: [packId, studioEditOk],
  studioAssets: [packId],
  studioCreate: [draftInputOk],
  studioRevise: [packId, itemId, provider, messagesOk],
  studioLayoutGet: [packId],
  studioLayoutSet: [packId, parses(StudioLayoutSchema)],
  studioPreviewRun: [playInputOk],
  studioPreviewCancel: [itemId],
  studioBundle: [packId, value => value === 'ocpack' || value === 'docx' || value === 'zip'],
  studioChat: [chatInputOk],
  studioChatCancel: [itemId],
  studioSnapshots: [packId],
  studioSnapshotRestore: [packId, itemId],
};

/** 창(IPC)도 원격과 같은 모양 검사를 쓴다. */
export function studioArgsOk(method: StudioArgsMethod, args: readonly unknown[]): boolean {
  const spec = STUDIO_ARGS[method];
  return args.length === spec.length && spec.every((check, index) => check(args[index]));
}

export function isStudioMethod(method: string): method is StudioArgsMethod {
  return Object.hasOwn(STUDIO_ARGS, method);
}

// Studio 작업 공유 링크(보기 전용). 소유자가 작품의 인물·관계·세계관(로어·세력·장소·연표) 요약만 서버에 올리고,
// 추측 불가한 링크를 아는 로그인 계정이 최신본을 읽기만 한다. 회차 본문·대화 시작 글·그림·소리·가격·등급은 올리지 않는다.
import { z } from 'zod';
import type { Pack } from '@brnd-corp/altr-pack';

export const STUDIO_LINK_PATH = '/v1/studio-links';
/** /v1/account 의 features 에 이 이름이 있을 때만 앱이 '링크 공유' 칸을 켠다. */
export const STUDIO_LINK_FEATURE = 'studio-link';
/** 링크 토큰: 32바이트 난수의 base64url(43자). 서버는 해시만 둔다. */
export const STUDIO_LINK_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** 스냅샷 JSON 한 벌의 상한(바이트). */
export const STUDIO_LINK_SNAPSHOT_MAX_BYTES = 256 * 1024;
/** 계정 하나가 둘 수 있는 활성 링크 수. */
export const STUDIO_LINK_ACCOUNT_MAX = 20;
export const STUDIO_LINK_VERSION = 1;

/** 필드별 상한. 원문을 통째로 옮기지 못하게 요약 수준에서 자른다. */
export const STUDIO_LINK_LIMITS = {
  characters: 200, personaChars: 600, anchors: 12, anchorChars: 200,
  lore: 500, loreKeys: 12, loreChars: 1200,
  bonds: 600, labelChars: 80,
  factions: 100, places: 200, timeline: 300, nameChars: 80, titleChars: 200,
} as const;
const L = STUDIO_LINK_LIMITS;
const idText = z.string().min(1).max(100);
const nameText = z.string().trim().min(1).max(L.nameChars);
/** 세계관 탭이 관계도를 세력·장소 상자로 묶을 때 쓰는 구성원 인물 id(선택). */
const membersList = z.array(idText).max(L.characters).optional();

export const StudioLinkSnapshotSchema = z.object({
  version: z.literal(STUDIO_LINK_VERSION),
  packId: idText,
  title: z.string().trim().min(1).max(L.titleChars),
  tagline: z.string().max(300).optional(),
  characters: z.array(z.object({
    id: idText, name: nameText, persona: z.string().max(L.personaChars), anchors: z.array(z.string().max(L.anchorChars)).max(L.anchors).optional(),
    /** 분류 표시(시리즈 등). 세계관 탭 필터에만 쓴다. */
    tags: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  }).strict()).max(L.characters),
  /** 인물 사이의 고정 관계(story.bonds)와 선언된 관계 변수의 라벨(story.relations). 숫자 값은 올리지 않는다. */
  bonds: z.array(z.object({ a: idText, b: idText, label: z.string().max(L.labelChars) }).strict()).max(L.bonds),
  lore: z.array(z.object({
    id: idText, keys: z.array(z.string().max(L.nameChars)).max(L.loreKeys), content: z.string().max(L.loreChars),
  }).strict()).max(L.lore),
  factions: z.array(z.object({ id: idText, name: nameText, members: membersList }).strict()).max(L.factions),
  places: z.array(z.object({ id: idText, name: nameText, x: z.number().min(0).max(95), y: z.number().min(0).max(95), members: membersList }).strict()).max(L.places),
  timeline: z.array(z.object({ id: idText, date: z.string().min(1).max(L.nameChars), title: z.string().min(1).max(L.nameChars) }).strict()).max(L.timeline),
}).strict();
export type StudioLinkSnapshot = z.infer<typeof StudioLinkSnapshotSchema>;

const clip = (text: string, max: number) => Array.from(text).slice(0, max).join('');

/** 세력·장소의 구성원(선택 필드). 이 계약이 팩 스키마보다 먼저 들어갈 수 있어 느슨하게 읽고, 팩에 있는 인물만 남긴다. */
function membersOf(item: object, ids: ReadonlySet<string>): { members?: string[] } {
  const raw = (item as { members?: unknown }).members;
  const members = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string' && ids.has(id)).slice(0, L.characters) : [];
  return members.length ? { members } : {};
}
function tagsOf(character: object): { tags?: string[] } {
  const raw = (character as { tags?: unknown }).tags;
  const tags = Array.isArray(raw) ? raw.filter((tag): tag is string => typeof tag === 'string' && tag.trim() !== '').map(tag => clip(tag.trim(), 40)).slice(0, 8) : [];
  return tags.length ? { tags } : {};
}

const bytesOf = (snapshot: StudioLinkSnapshot) => new TextEncoder().encode(JSON.stringify(snapshot)).length;

/**
 * 상한(STUDIO_LINK_SNAPSHOT_MAX_BYTES)을 넘으면 이 순서로 줄인다: 고정 사실 → 인물 소개 → 로어 길이 → 로어 개수.
 * 인물·관계·세력·장소·연표는 세계관 탭의 뼈대라 남긴다.
 */
const SHRINK: readonly ((s: StudioLinkSnapshot) => StudioLinkSnapshot)[] = [
  s => ({ ...s, characters: s.characters.map(c => c.anchors ? { ...c, anchors: c.anchors.slice(0, 3) } : c) }),
  s => ({ ...s, characters: s.characters.map(({ anchors: _a, ...c }) => c) }),
  s => ({ ...s, characters: s.characters.map(c => ({ ...c, persona: clip(c.persona, 300) })) }),
  s => ({ ...s, lore: s.lore.map(l => ({ ...l, content: clip(l.content, 600) })) }),
  s => ({ ...s, lore: s.lore.map(l => ({ ...l, content: clip(l.content, 300) })) }),
  s => ({ ...s, characters: s.characters.map(c => ({ ...c, persona: clip(c.persona, 120) })) }),
  s => ({ ...s, lore: s.lore.map(l => ({ ...l, content: clip(l.content, 120) })) }),
];

/** 팩에서 올릴 요약만 뽑는다. 상한을 넘는 글은 자르고 개수는 앞에서부터 상한까지만 두며, 전체가 크기 상한을 넘으면 SHRINK 순서로 줄인다. */
export function buildStudioLinkSnapshot(pack: Pack): StudioLinkSnapshot {
  const story = pack.story;
  const ids = new Set(pack.characters.map(character => character.id));
  const relations = (story?.relations ?? []).filter(relation => relation.to !== 'user' && ids.has(relation.to));
  let snapshot: StudioLinkSnapshot = {
    version: STUDIO_LINK_VERSION,
    packId: pack.manifest.id,
    title: clip(pack.manifest.name, L.titleChars),
    ...(pack.manifest.tagline ? { tagline: clip(pack.manifest.tagline, 300) } : {}),
    characters: pack.characters.slice(0, L.characters).map(character => ({
      id: character.id, name: clip(character.name, L.nameChars), persona: clip(character.persona, L.personaChars),
      ...(character.anchors?.length ? { anchors: character.anchors.slice(0, L.anchors).map(anchor => clip(anchor, L.anchorChars)) } : {}),
      ...tagsOf(character),
    })),
    bonds: [
      ...(story?.bonds ?? []).map(bond => ({ a: bond.a, b: bond.b, label: clip(bond.label, L.labelChars) })),
      ...relations.map(relation => ({ a: relation.from, b: relation.to, label: clip(relation.label, L.labelChars) })),
    ].slice(0, L.bonds),
    lore: pack.lore.slice(0, L.lore).map(entry => ({
      id: entry.id, keys: entry.keys.slice(0, L.loreKeys).map(key => clip(key, L.nameChars)), content: clip(entry.content, L.loreChars),
    })),
    factions: (story?.factions ?? []).slice(0, L.factions).map(item => ({ id: item.id, name: clip(item.name, L.nameChars), ...membersOf(item, ids) })),
    places: (story?.places ?? []).slice(0, L.places).map(item => ({ id: item.id, name: clip(item.name, L.nameChars), x: item.x, y: item.y, ...membersOf(item, ids) })),
    timeline: (story?.timeline ?? []).slice(0, L.timeline).map(item => ({ id: item.id, date: clip(item.date, L.nameChars), title: clip(item.title, L.nameChars) })),
  };
  for (const shrink of SHRINK) {
    if (bytesOf(snapshot) <= STUDIO_LINK_SNAPSHOT_MAX_BYTES) return snapshot;
    snapshot = shrink(snapshot);
  }
  // 마지막: 로어를 뒤에서부터 덜어 상한 안에 넣는다.
  while (bytesOf(snapshot) > STUDIO_LINK_SNAPSHOT_MAX_BYTES && snapshot.lore.length) snapshot = { ...snapshot, lore: snapshot.lore.slice(0, -1) };
  return snapshot;
}

export const StudioLinkCreateRequestSchema = z.object({
  snapshot: StudioLinkSnapshotSchema,
  /** true 면 옛 링크를 취소하고 새 토큰을 만든다. 없으면 있는 링크의 내용만 새로 올린다. */
  rotate: z.boolean().optional(),
}).strict();
export const StudioLinkOpenRequestSchema = z.object({ token: z.string().regex(STUDIO_LINK_TOKEN) }).strict();

/** 소유자에게 보이는 링크 상태. token 은 만들거나 재발급한 응답에만 실린다. */
export const StudioLinkInfoSchema = z.object({
  linkId: z.string(), packId: z.string(), revision: z.number().int().positive(), createdAt: z.number().int(), updatedAt: z.number().int(),
  token: z.string().regex(STUDIO_LINK_TOKEN).optional(),
}).strict();
export type StudioLinkInfo = z.infer<typeof StudioLinkInfoSchema>;
export const StudioLinkInfoResponseSchema = z.object({ link: StudioLinkInfoSchema.nullable() }).strict();
export const StudioLinkOpenResponseSchema = z.object({
  snapshot: StudioLinkSnapshotSchema, revision: z.number().int().positive(), updatedAt: z.number().int(),
}).strict();
export type StudioLinkOpenResponse = z.infer<typeof StudioLinkOpenResponseSchema>;

export const STUDIO_LINK_PATHS = {
  collection: STUDIO_LINK_PATH,
  byPack: (packId: string) => STUDIO_LINK_PATH + '/packs/' + encodeURIComponent(packId),
  link: (linkId: string) => STUDIO_LINK_PATH + '/' + encodeURIComponent(linkId),
  open: STUDIO_LINK_PATH + '/open',
} as const;

/** 공유 링크 URL. 토큰은 프래그먼트에 둬 서버 로그·Referer 로 새지 않게 한다. */
export const studioLinkUrl = (webOrigin: string, token: string) => webOrigin.replace(/\/+$/, '') + '/s#' + token;
/** 붙여 넣은 글에서 토큰을 꺼낸다(URL 전체 또는 토큰만). 형식이 틀리면 null. */
export function studioLinkTokenOf(input: string): string | null {
  const text = input.trim();
  const tail = text.includes('#') ? text.slice(text.lastIndexOf('#') + 1) : text;
  return STUDIO_LINK_TOKEN.test(tail) ? tail : null;
}

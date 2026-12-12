// 팩 장르 고정 목록과 판별(zod 없음). 렌더러(게시 팝업 '정하기'·Story 장르 칩)가 값으로 쓰므로 스키마 모듈(schema.ts)과 떼어 둔다.
// 스키마(PackGenreSchema·PackGenresSchema)는 schema.ts 에 있고, 이 모듈의 값은 schema.ts 도 다시 내보낸다.

/**
 * 팩 장르 고정 목록(Story 장르 칩 줄과 같은 값·순서). 값은 바뀌지 않는 영문 id 이고 화면 이름은 core 의 pack/genres.ts 가 갖는다.
 * 앞 10개는 칩 줄, 뒤 3개(fanfic·utility·other)는 '더보기' 안에 둔다. 트로프 tags 와 따로다.
 */
export const PACK_GENRES = [
  'simulation', 'romance', 'gl', 'roleplay', 'scifiFantasy', 'rofan', 'sliceOfLife', 'martialArts', 'period', 'bl',
  'fanfic', 'utility', 'other',
] as const;
export type PackGenre = typeof PACK_GENRES[number];
/** 팩 하나가 고를 수 있는 장르 수(게시 팝업 '정하기' 에서 1~2개). */
export const MAX_PACK_GENRES = 2;

export function isPackGenre(value: unknown): value is PackGenre {
  return typeof value === 'string' && (PACK_GENRES as readonly string[]).includes(value);
}

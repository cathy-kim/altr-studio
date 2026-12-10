// id 형식(zod 없음). 렌더러가 쓰는 packCommand 도 이 규칙을 쓴다. 스키마는 schema.ts 에 있다.
/** 파일 경로 한 칸으로 써도 안전한 id. 캐릭터 id 와 기억 노트 폴더 이름에 쓴다. */
export const PATH_SEGMENT_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** These two local IDs use a character that published product IDs cannot contain. */
export function isCreativeBuiltinId(id: string) {
  return id === 'builtin_webnovel' || id === 'builtin_webtoon-cover';
}

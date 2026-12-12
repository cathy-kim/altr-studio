// 작품 접속 표시(core sync/workspace.ts WorkPresence*)의 zod 없는 상수. 렌더러가 하트비트 간격·노드 키 규칙을 쓰려고 떼어 둔다
// (렌더러 번들에 zod 를 싣지 않는다). workspace.ts 가 같은 이름으로 다시 내보낸다.
/** 앱이 하트비트를 보내는 간격. */
export const WORK_PRESENCE_INTERVAL_MS = 5_000;
/** 노드 키 최대 길이. */
export const WORK_PRESENCE_NODE_MAX = 128;
/** 노드 키: 소문자 section, 콜론, 공백·제어 문자 없는 id. */
export const WORK_PRESENCE_NODE = /^[a-z][a-z0-9_-]{0,31}:[^\s\x00-\x1f\x7f]+$/u;

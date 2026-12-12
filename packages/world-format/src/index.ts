/**
 * @brnd-corp/altr-world-format: segye.world/1 세계 문서의 타입·상한·검사기·정규화 해시·story 팩 변환기.
 * 이 폴더 밖을 가져오지 않는다(boundary.test.ts).
 */
export * from './limits.ts';
export type * from './types.ts';
export { validateWorld } from './validate.ts';
export { assignEngineKeys, usesFlow, withEngineKeys } from './keys.ts';
export { describeError, type ErrorDetail } from './messages.ts';
export { byteLength, canonicalJson, codePoints, hasUrl, normalizeText, sha256Hex, worldHash } from './normalize.ts';
export { storyPackToWorld, type ConvertNote, type ConvertOptions, type ConvertReport, type ConvertResult, type ConvertTruncation, type StoryPackInput } from './convert.ts';

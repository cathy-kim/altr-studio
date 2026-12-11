/**
 * 고정 예제 판정 도우미. 오류를 '칸 경로 오류 코드' 문자열로 바꿔 순서와 무관하게 비교한다.
 */
import type { ValidateResult } from '../types.ts';
import type { WorldCase } from './cases.ts';

/** 결과의 오류를 정렬한 '경로 코드' 목록으로. 통과면 null. */
export function errorKeys(result: ValidateResult): string[] | null {
  return result.ok ? null : result.errors.map(e => `${e.path} ${e.code}`).sort();
}

/** 예제의 기대 판정을 같은 모양으로. */
export function expectedKeys(c: WorldCase): string[] | null {
  return c.errors === null ? null : [...c.errors].sort();
}

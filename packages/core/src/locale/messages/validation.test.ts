import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { parseManifest } from '@brnd-corp/altr-plugin-api';
import { validationMessage } from '../validation-error.ts';
import ko from './validation.ko.ts';

function firstIssue(schema: z.ZodType, value: unknown) {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('통과하면 안 된다');
  return result.error.issues[0]!;
}

describe('validationMessage (zod 4)', () => {
  it('record 키 정규식 실패는 invalid_string 문구를 낸다', () => {
    const schema = z.record(z.string().regex(/^a/), z.string());
    expect(validationMessage(firstIssue(schema, { b: 'x' }), 'ko')).toBe(ko.invalid_string);
  });

  it('필수 enum·literal 누락은 필수 문구를 낸다', () => {
    const schema = z.object({ kind: z.enum(['a', 'b']), mode: z.literal('x') });
    const result = schema.safeParse({});
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues.map(issue => validationMessage(issue, 'ko'))).toEqual([ko.required, ko.required]);
  });

  it('잘못된 enum 값은 허용 값 목록을 보인다', () => {
    const schema = z.object({ kind: z.enum(['a', 'b']) });
    expect(validationMessage(firstIssue(schema, { kind: 'z' }), 'ko')).toContain('a, b');
  });

  it('표에 없는 custom 이슈는 원문 그대로 나온다', () => {
    const result = parseManifest({ command: '/humanize' }, { origin: 'market' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(validationMessage(result.issues[0]!, 'ko')).toBe('내장 명령은 bundled 플러그인만 사용할 수 있습니다');
  });

  it('표에 있는 custom 문구는 언어별로 바뀐다', () => {
    const schema = z.string().refine(() => false, { message: ko.packId });
    expect(validationMessage(firstIssue(schema, 'x'), 'en')).not.toBe(ko.packId);
  });
});

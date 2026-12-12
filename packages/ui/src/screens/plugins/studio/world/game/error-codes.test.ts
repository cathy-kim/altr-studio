/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateWorld } from '@brnd-corp/altr-world-format';
import { expect, test } from 'vitest';
import { ALL_CASES } from '../../../../../../../world-format/src/fixtures/cases.ts';
import { ERROR_CODES } from './game-model.ts';
import { errorText } from './fields.tsx';

const formatSrc = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../../world-format/src');

/** 형식 패키지 소스가 낼 수 있는 오류 코드: fail(…, '코드') 글자, pick 이 만드는 bad_<칸>, bad_${key} 를 도는 칸 목록. */
function sourceCodes(): Set<string> {
  const codes = new Set<string>();
  for (const file of readdirSync(formatSrc).filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'))) {
    const text = readFileSync(resolve(formatSrc, file), 'utf8');
    for (const match of text.matchAll(/fail\([^;]*?,\s*'([a-z][a-zA-Z_]*)'/g)) codes.add(match[1]!);
    for (const match of text.matchAll(/'(bad_[a-zA-Z_]+|count_[a-z]+|too_[a-z]+|tier_age|key_changed|duplicate_key|unknown_field)'/g)) codes.add(match[1]!);
    for (const match of text.matchAll(/c\.pick\([^,]+,\s*'([a-zA-Z]+)'/g)) codes.add(`bad_${match[1]}`);
    for (const match of text.matchAll(/\[\s*'([a-zA-Z]+)'\s*,\s*[A-Z_]+\s*\]/g)) codes.add(`bad_${match[1]}`);
    for (const match of text.matchAll(/for \(const key of \[([^\]]+)\] as const\)[\s\S]{0,400}?`bad_\$\{key\}`/g)) {
      for (const key of match[1]!.matchAll(/'([a-zA-Z]+)'/g)) codes.add(`bad_${key[1]}`);
    }
  }
  return codes;
}

/** 고정 예제를 실제로 검사해 나온 코드와 예제에 적힌 기대 코드. */
function caseCodes(): Set<string> {
  const codes = new Set<string>();
  for (const item of ALL_CASES) {
    const result = validateWorld(item.input, item.prev === undefined ? {} : { prev: item.prev });
    if (!result.ok) for (const error of result.errors) codes.add(error.code);
    for (const expected of item.errors ?? []) codes.add(expected.split(' ').at(-1)!);
  }
  return codes;
}

test('형식 패키지가 낼 수 있는 오류 코드마다 편집기 문구가 따로 있다(새 코드가 일반 문구로 조용히 빠지지 않게)', () => {
  const known = new Set<string>(ERROR_CODES);
  const missing = [...new Set([...sourceCodes(), ...caseCodes()])].filter(code => !known.has(code)).sort();
  expect(missing).toEqual([]);
});

test('소스에서 코드를 실제로 찾는다(정규식이 깨져 빈 목록으로 통과하지 않게)', () => {
  const codes = sourceCodes();
  for (const code of ['required', 'too_long', 'bad_id', 'bad_temper', 'bad_weather', 'bad_dayMinutes', 'bad_target']) expect(codes, code).toContain(code);
});

// too_long 오류 번역 문구는 최대 길이({max})를 포함해야 한다
test('errorText 는 too_long 오류를 한국어가 아닌 로케일에서 최대 글자 수를 포함해 번역한다', () => {
  const error = { path: 'name', code: 'too_long' as const, message: '이름이 최대 100자를 넘었어요.' };
  const result = errorText(error, 'en');
  expect(result).toContain('100');
});

test('too_long 오류 문장에서 상한 값을 못 읽으면 던지지 않고 값 없는 문구를 쓴다', () => {
  expect(errorText({ path: 'name', code: 'too_long', message: '' }, 'ko')).toBe('글이 너무 길어요.');
  // 다른 언어 화면에서 서버 문장이 "최대 N자" 꼴이 아니어도 던지지 않는다.
  expect(() => errorText({ path: 'name', code: 'too_long', message: 'Too long.' }, 'en')).not.toThrow();
});

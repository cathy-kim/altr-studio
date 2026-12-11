/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateWorld } from '@altr/world-format';
import { expect, test } from 'vitest';
import { ALL_CASES } from '../../../../../../../world-format/src/fixtures/cases.ts';
import { ERROR_CODES } from './game-model.ts';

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

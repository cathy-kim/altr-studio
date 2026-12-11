/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PAGE_TOKENS, pageTokenCss } from './page-tokens.ts';

/*
 * 플러그인 화면 토큰 계약. page-tokens.contract.json 은 지금까지 내보낸 이름이다.
 * PAGE_TOKENS 는 그 목록을 같은 순서로 앞에 그대로 두고 뒤에만 더할 수 있다.
 * 이름을 더했으면 UPDATE_PAGE_TOKENS=1 로 이 테스트를 돌려 계약에 넣는다.
 * 앱 테마(tokens.css)가 이름마다 값을 정의하는지는 @opencharacter/ui 의 theme/page-tokens.test.ts 가 본다.
 */
const CONTRACT_PATH = resolve(import.meta.dirname, 'page-tokens.contract.json');
const contract = JSON.parse(readFileSync(CONTRACT_PATH, 'utf8')) as string[];

describe('plugin page token contract', () => {
  test('names are only added, never renamed, removed or reordered', () => {
    if (process.env.UPDATE_PAGE_TOKENS === '1' && PAGE_TOKENS.length > contract.length) {
      writeFileSync(CONTRACT_PATH, JSON.stringify(PAGE_TOKENS, null, 2) + '\n');
      return;
    }
    expect(PAGE_TOKENS.slice(0, contract.length)).toEqual(contract);
    expect(PAGE_TOKENS.length, 'new page tokens: run with UPDATE_PAGE_TOKENS=1 to add them to the contract').toBe(contract.length);
  });

  test('names are unique custom properties', () => {
    expect(new Set(PAGE_TOKENS).size).toBe(PAGE_TOKENS.length);
    expect(PAGE_TOKENS.filter((name) => !/^--[a-z0-9-]+$/.test(name))).toEqual([]);
  });

  test('pageTokenCss writes the current values and skips empty or unsafe ones', () => {
    const values: Record<string, string> = { '--oc-bg': ' #121212 ', '--oc-accent': '#1A6CF0', '--oc-text': 'red; } body { color: blue' };
    const css = pageTokenCss({ getPropertyValue: (name: string) => values[name] ?? '' });
    expect(css).toBe(':root {\n  --oc-bg: #121212;\n  --oc-accent: #1A6CF0;\n}');
  });
});

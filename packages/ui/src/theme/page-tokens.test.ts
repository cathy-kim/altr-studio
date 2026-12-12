/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PAGE_TOKENS } from '@brnd-corp/altr-plugin-api';

/*
 * 플러그인 화면 토큰 계약(PAGE_TOKENS)은 @brnd-corp/altr-plugin-api 가 정본이다. 앱은 이름마다 값을 tokens.css 에 정의해 플러그인 화면 :root 에 넣는다.
 * 이름을 더하거나 지키는 규칙은 packages/plugin-api/src/page-tokens.test.ts 가 본다.
 */
const tokensCss = readFileSync(resolve(process.cwd(), 'packages/ui/src/theme/tokens.css'), 'utf8');

describe('plugin page tokens in the app theme', () => {
  test('every contract name is defined in tokens.css', () => {
    const missing = PAGE_TOKENS.filter((name) => !new RegExp(`(^|\\s)${name}\\s*:`, 'm').test(tokensCss));
    expect(missing).toEqual([]);
  });
});

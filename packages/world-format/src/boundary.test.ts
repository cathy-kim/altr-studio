/// <reference types="node" />
/**
 * 형식 모듈 경계. 이 폴더는 나중에 폴더째 다른 패키지로 옮길 수 있어야 한다.
 * - 시험이 아닌 파일은 이 폴더 안의 상대 경로만 가져온다(패키지·node 내장·폴더 밖 경로 금지).
 * - node 전역(process·Buffer·require)을 쓰지 않는다. 해시는 globalThis.crypto.subtle 로 한다.
 * - 내부 서비스 도메인은 이 폴더 어디에도(시험 포함) 적지 않는다. 실제 도메인 목록은 이 폴더에 두지 않고
 *   원본 리포의 공개 내보내기 누출 검사가 본다(조각으로 나눠 이어 붙인 표기도 잡는다). 여기서는 같은 검사를 가상 도메인으로 시험한다.
 */
import { describe, expect, test } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const ROOT = import.meta.dirname;
/** 시험용 가상 도메인(실제 서비스 주소가 아니다). */
const SAMPLE_DOMAIN = 'example-ops.test';

interface Violation { file: string; rule: 'outside_import' | 'bare_import' | 'node_global' | 'internal_domain'; detail: string }

const SPECIFIERS = [
  /\b(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];
const NODE_GLOBALS = /\b(?:process\.|Buffer\b|require\s*\(|__dirname\b|__filename\b)/;

const isTest = (file: string): boolean => file.endsWith('.test.ts');

/** 파일 하나(폴더 기준 상대 경로)와 그 원문에서 경계 위반을 찾는다. domains 를 주면 그 도메인 원문도 찾는다. */
export function scanSource(file: string, text: string, domains: readonly string[] = []): Violation[] {
  const found: Violation[] = [];
  for (const domain of domains) if (text.includes(domain)) found.push({ file, rule: 'internal_domain', detail: domain });
  if (isTest(file)) return found;
  for (const pattern of SPECIFIERS) {
    for (const match of text.matchAll(pattern)) {
      const spec = match[1] ?? '';
      if (!spec.startsWith('./') && !spec.startsWith('../')) { found.push({ file, rule: 'bare_import', detail: spec }); continue; }
      const target = resolve(ROOT, dirname(file), spec);
      if (target !== ROOT && !target.startsWith(ROOT + sep)) found.push({ file, rule: 'outside_import', detail: spec });
    }
  }
  const global = NODE_GLOBALS.exec(text);
  if (global) found.push({ file, rule: 'node_global', detail: global[0] });
  return found;
}

const listFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const full = join(dir, entry.name);
  if (entry.isDirectory()) return listFiles(full);
  return /\.(?:ts|json|md)$/.test(entry.name) ? [relative(ROOT, full)] : [];
});

describe('world-format 경계', () => {
  test('폴더의 파일 전부가 경계를 지킨다', () => {
    const files = listFiles(ROOT);
    expect(files).toContain('index.ts');
    const violations = files.flatMap(file => scanSource(file, readFileSync(join(ROOT, file), 'utf8')));
    expect(violations).toEqual([]);
  });

  test('패키지·node 내장 import 를 잡는다', () => {
    expect(scanSource('a.ts', "import { z } from 'zod';").map(v => v.rule)).toEqual(['bare_import']);
    expect(scanSource('a.ts', "import { createHash } from 'node:crypto';").map(v => v.rule)).toEqual(['bare_import']);
    expect(scanSource('a.ts', "export * from '@brnd-corp/altr-pack';").map(v => v.rule)).toEqual(['bare_import']);
    expect(scanSource('a.ts', "const m = await import('fs');").map(v => v.rule)).toEqual(['bare_import']);
  });

  test('폴더 밖 상대 경로를 잡고 폴더 안 경로는 둔다', () => {
    expect(scanSource('a.ts', "import type { Pack } from '../pack/load.ts';").map(v => v.rule)).toEqual(['outside_import']);
    expect(scanSource('fixtures/x.ts', "import { validateWorld } from '../validate.ts';")).toEqual([]);
    expect(scanSource('fixtures/x.ts', "import { x } from '../../story/world.ts';").map(v => v.rule)).toEqual(['outside_import']);
    expect(scanSource('a.ts', "import { LIMITS } from './limits.ts';")).toEqual([]);
  });

  test('node 전역을 잡는다', () => {
    expect(scanSource('a.ts', 'const b = Buffer.from("x");').map(v => v.rule)).toEqual(['node_global']);
    expect(scanSource('a.ts', 'const e = process.env.X;').map(v => v.rule)).toEqual(['node_global']);
  });

  test('준 도메인은 시험 파일에서도 잡는다', () => {
    const text = `const u = 'https://world.${SAMPLE_DOMAIN}/mcp';`;
    expect(scanSource('a.ts', text, [SAMPLE_DOMAIN]).map(v => v.rule)).toEqual(['internal_domain']);
    expect(scanSource('a.test.ts', text, [SAMPLE_DOMAIN]).map(v => v.rule)).toEqual(['internal_domain']);
    expect(scanSource('a.test.ts', text)).toEqual([]);
  });

  test('시험 파일의 node 내장 import 는 허용한다', () => {
    expect(scanSource('a.test.ts', "import { readFileSync } from 'node:fs';")).toEqual([]);
  });
});

/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const BASELINE_PATH = resolve(process.cwd(), 'packages/ui/src/theme/style-values-baseline.json');
const baseline: unknown = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));

/*
 * 값 하드코딩 베이스라인 가드. 색은 tokens.test.ts 가 이미 tokens.css 밖에서 막는다.
 * 여기서는 글자 크기·굵기·반경·그림자·z-index 를 직접 적은 곳을 파일·종류별로 세고,
 * 베이스라인보다 늘면 실패한다. 옛 화면은 한 화면씩 토큰으로 옮기고, 새 코드는 토큰에서 시작한다.
 * 줄였으면 UPDATE_STYLE_BASELINE=1 로 이 테스트를 돌려 낮아진 수를 잠근다.
 */
const sources = import.meta.glob<string>(['../**/*.css', '../**/*.tsx', '!../**/*.test.tsx', '!../vendor/**'], {
  query: '?raw', import: 'default', eager: true,
});

export const KINDS = ['fontSize', 'fontWeight', 'radius', 'shadow', 'zIndex'] as const;
type Kind = (typeof KINDS)[number];
type Counts = Partial<Record<Kind, number>>;

/** var(...) 호출(대체값 포함)을 지워 직접 적은 값만 남긴다. */
function withoutVars(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    if (value.startsWith('var(', i)) {
      let depth = 0;
      for (; i < value.length; i += 1) {
        if (value[i] === '(') depth += 1;
        else if (value[i] === ')' && --depth === 0) break;
      }
      continue;
    }
    out += value[i];
  }
  return out;
}

const hasLength = (value: string) => [...value.matchAll(/(^|[\s(,/-])(\d*\.?\d+)(px|rem|em)\b/g)].some((m) => Number(m[2]) !== 0);

export function countCss(css: string): Counts {
  const counts: Record<Kind, number> = { fontSize: 0, fontWeight: 0, radius: 0, shadow: 0, zIndex: 0 };
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, property = '', raw = ''] of source.matchAll(/(?:^|[;{\s])([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) {
    const value = withoutVars(raw.trim());
    if (property === 'font-size' || property === 'font') { if (hasLength(value)) counts.fontSize += 1; }
    else if (property === 'font-weight') { if (/\d/.test(value)) counts.fontWeight += 1; }
    else if (/^border(-[a-z]+)*-radius$/.test(property)) { if (hasLength(value)) counts.radius += 1; }
    else if (property === 'box-shadow') { if (hasLength(value)) counts.shadow += 1; }
    else if (property === 'z-index') { if (/\d/.test(value)) counts.zIndex += 1; }
  }
  return counts;
}

/** TSX 의 Tailwind 임의값(text-[13px]·font-[600]·z-[60]·z-50)과 인라인 style 숫자. */
export function countTsx(text: string): Counts {
  const n = (re: RegExp) => (text.match(re) ?? []).length;
  return {
    fontSize: n(/\btext-\[\d[^\]]*\]/g) + n(/\bfontSize:\s*['"]?\d/g),
    fontWeight: n(/\bfont-\[\d+\]/g) + n(/\bfontWeight:\s*['"]?\d/g),
    radius: n(/\bborderRadius:\s*['"]?[1-9]/g),
    shadow: n(/\bboxShadow:\s*['"]/g),
    zIndex: n(/(?<![\w-])-?z-(?:\[\d+\]|\d+)(?![\w-])/g) + n(/\bzIndex:\s*-?\d/g),
  };
}

export function countAll(files: Record<string, string>): Record<string, Counts> {
  const result: Record<string, Counts> = {};
  for (const path of Object.keys(files).sort()) {
    if (path.endsWith('/tokens.css')) continue;
    const counts = path.endsWith('.css') ? countCss(files[path]!) : countTsx(files[path]!);
    const nonzero = Object.fromEntries(Object.entries(counts).filter(([, c]) => c > 0));
    if (Object.keys(nonzero).length) result[path.replace(/^\.\.\//, '')] = nonzero;
  }
  return result;
}

describe('style values baseline', () => {
  test('counts written-out values and ignores var() and tokens', () => {
    expect(countCss('a{font-size:13px;font-weight:600;border-radius:8px;z-index:3;box-shadow:0 1px 2px var(--x)}')).toEqual({
      fontSize: 1, fontWeight: 1, radius: 1, shadow: 1, zIndex: 1,
    });
    expect(countCss('a{font-size:var(--oc-text-md);border-radius:0;z-index:var(--z, 3);/* font-size: 9px */}')).toEqual({
      fontSize: 0, fontWeight: 0, radius: 0, shadow: 0, zIndex: 0,
    });
    expect(countTsx('<p className="text-[13px] font-[600] z-50 text-sm z-[60]" style={{ zIndex: 2 }} />')).toEqual({
      fontSize: 1, fontWeight: 1, radius: 0, shadow: 0, zIndex: 3,
    });
  });

  test('no file writes out more values than its baseline', () => {
    const current = countAll(sources);
    if (process.env.UPDATE_STYLE_BASELINE === '1') {
      // ui 프로젝트는 jsdom 이라 import.meta.url 이 파일 경로가 아니다. vitest 는 저장소 루트에서 돈다.
      writeFileSync(BASELINE_PATH, JSON.stringify(current, null, 2) + '\n');
      return;
    }
    const before = baseline as Record<string, Counts>;
    const grown: string[] = [];
    for (const path of new Set([...Object.keys(before), ...Object.keys(current)])) {
      for (const kind of KINDS) {
        const was = before[path]?.[kind] ?? 0;
        const now = current[path]?.[kind] ?? 0;
        if (now > was) grown.push(`${path}: ${kind} ${was} → ${now}`);
      }
    }
    expect(grown, '토큰(var(--oc-*)·Tailwind 스케일)을 쓰거나, 정말 없는 값이면 tokens.css 에 이름을 붙여 추가한다').toEqual([]);
  });
});

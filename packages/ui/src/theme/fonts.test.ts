import { expect, test } from 'vitest';

const sheets = import.meta.glob<string>(['../**/*.css'], { query: '?raw', import: 'default', eager: true });
const tokens = Object.entries(sheets).find(([path]) => path.endsWith('/tokens.css'))?.[1] ?? '';
const fonts = Object.entries(sheets).find(([path]) => path.endsWith('/fonts.css'))?.[1] ?? '';

test('브랜드 서체 파일은 Geist·Geist Mono 만 싣는다', () => {
  const imports = [...fonts.matchAll(/@import\s+"([^"]+)"/g)].map((match) => match[1]);
  expect(imports).toEqual(['@fontsource-variable/geist/wght.css', '@fontsource-variable/geist-mono/wght.css']);
});

test('UI 스택은 Geist 다음에 한국어 서체를 두고, Tailwind font-sans·font-mono 도 같은 스택을 쓴다', () => {
  const ui = /--oc-font-ui:\s*([^;]+);/.exec(tokens)?.[1] ?? '';
  expect(ui.split(',')[0]?.trim()).toBe('"Geist Variable"');
  expect(ui.indexOf('Pretendard')).toBeGreaterThan(ui.indexOf('Geist'));
  expect(ui).toContain('Apple SD Gothic Neo');
  expect(/--oc-font-mono:\s*"Geist Mono Variable"/.test(tokens)).toBe(true);
  expect(tokens).toContain('--font-sans: var(--oc-font-ui);');
  expect(tokens).toContain('--font-mono: var(--oc-font-mono);');
  expect(tokens).toMatch(/html:lang\(ja\)\s*\{\s*--oc-font-ui:[^;]*"Hiragino Sans"/);
});

test('옛 서체(Inter·Space Grotesk·IBM Plex Mono)를 이름으로 부르지 않는다', () => {
  const offenders = Object.entries(sheets).filter(([, text]) => /\bInter\b|Space Grotesk|IBM Plex/.test(text)).map(([path]) => path);
  expect(offenders).toEqual([]);
});

import { expect, test } from 'vitest';

const css = Object.values(import.meta.glob<string>('./tokens.css', { query: '?raw', import: 'default', eager: true }))[0] ?? '';

/** 파일에서 처음 나오는 선언 값을 읽는다(Studio 토큰은 :root 에 한 번만 둔다). */
function token(name: string): string {
  const value = new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1]?.trim();
  if (!value) throw new Error(`token ${name} not found`);
  return value;
}
type RGBA = [number, number, number, number];
function parse(color: string): RGBA {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (hex) return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(1) as RGBA;
  const rgba = /^rgba?\(([^)]+)\)$/.exec(color)?.[1]?.split(',').map(Number);
  if (rgba && rgba.length >= 3) return [rgba[0]!, rgba[1]!, rgba[2]!, rgba[3] ?? 1];
  throw new Error(`cannot parse ${color}`);
}
const over = (fg: RGBA, bg: RGBA): RGBA => [0, 1, 2].map(i => fg[i]! * fg[3] + bg[i]! * (1 - fg[3])).concat(1) as RGBA;
const luminance = ([r, g, b]: RGBA) => [r, g, b].map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
  .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
function contrast(fg: string, bg: string): number {
  const back = parse(token(bg)), front = over(parse(token(fg)), back);
  const [a, b] = [luminance(front), luminance(back)].sort((x, y) => y - x) as [number, number];
  return (a + 0.05) / (b + 0.05);
}

test('Studio 강조색은 앱 ALTR 블루와 같다', () => {
  expect(token('oc-studio-accent').toUpperCase()).toBe('#1A6CF0');
  expect(token('oc-studio-accent-text').toUpperCase()).toBe('#6EA0FF');
  expect(token('oc-studio-accent-edge').toUpperCase()).toBe('#1558CE');
});

test('Studio CSS 는 강조 글자에 면 블루(--oc-studio-accent)를 쓰지 않는다', () => {
  const sheets = import.meta.glob<string>('../screens/plugins/**/*.css', { query: '?raw', import: 'default', eager: true });
  const offenders = Object.entries(sheets).flatMap(([path, text]) =>
    [...text.matchAll(/(?<![-\w])color:\s*var\(--oc-studio-accent\)/g)].map(() => path));
  expect(Object.keys(sheets).length).toBeGreaterThan(0);
  expect(offenders).toEqual([]);
});

test.each([
  ['oc-studio-text-2', 'oc-studio-bg'], ['oc-studio-text-2', 'oc-studio-panel'],
  ['oc-studio-text-3', 'oc-studio-bg'], ['oc-studio-text-3', 'oc-studio-panel'],
  ['oc-studio-text-muted', 'oc-studio-panel'],
  ['oc-studio-accent-text', 'oc-studio-panel'], ['oc-studio-accent-text', 'oc-studio-bg'],
  ['oc-studio-danger', 'oc-studio-panel'],
  ['oc-studio-on-accent', 'oc-studio-accent'], ['oc-studio-on-accent', 'oc-studio-accent-edge'],
])('%s 글자는 %s 위에서 4.5:1 이상이다', (fg, bg) => {
  expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
});

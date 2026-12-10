import { describe, expect, test } from 'vitest';
import { COLORS, RADIUS, TYPE, WEIGHT, type ColorToken } from './tokens.ts';

const sources = import.meta.glob<string>(['../**/*.tsx', '../**/*.css', '!../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true });
const entries = Object.entries(sources);

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const channels = [0, 2, 4].map((at) => Number.parseInt(value.slice(at, at + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

// <Button ...> 여는 태그를 잘라 낸다. 속성의 { } 안(화살표 함수 =>, 비교식 >)은 태그 끝으로 보지 않는다.
function buttonTags(text: string): string[] {
  const tags: string[] = [];
  for (const match of text.matchAll(/<Button\b/g)) {
    const start = match.index ?? 0;
    let depth = 0;
    for (let i = start + match[0].length; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      else if (ch === '>' && depth === 0) { tags.push(text.slice(start, i + 1)); break; }
    }
  }
  return tags;
}

describe('design guard', () => {
  test('scans the ui sources', () => {
    expect(entries.some(([path]) => path.endsWith('tokens.css'))).toBe(true);
    expect(entries.some(([path]) => path.endsWith('Portrait.tsx'))).toBe(true);
  });

  const ROUND_FULL_FILES = ['/Portrait.tsx', '/detail/DetailSections.tsx'];
  const DETAIL_HERO_GRADIENTS = ['bg-gradient-to-b from-bg/20 to-bg', 'md:bg-gradient-to-r md:from-bg/90 md:via-bg/55 md:to-transparent'];

  test('rounded classes are only the token scale, and rounded-full only in Portrait', () => {
    const allowed = new Set(['rounded-none', 'rounded-sm', 'rounded-md', 'rounded-lg', 'rounded-full']);
    for (const [path, text] of entries) {
      for (const match of text.matchAll(/\brounded(?:-[\w[\]/.]+)*/g)) {
        // 모서리 지정(rounded-tl-sm 등)은 모서리를 떼고 스케일로 판정한다.
        const name = match[0].replace(/^rounded-(?:tl|tr|bl|br|ss|se|es|ee|t|b|l|r|s|e)(?=-|$)/, 'rounded');
        expect(allowed.has(name), `${path}: ${name}`).toBe(true);
        // 원형은 Portrait 와 상세 화면 단계 배지(DetailSections)만. 배지 예외는 2026-12-08 사용자 결정.
        if (name === 'rounded-full') expect(ROUND_FULL_FILES.some((file) => path.endsWith(file)), `${path}: rounded-full`).toBe(true);
      }
    }
  });

  test('강조 버튼은 accent 변형으로 쓰고 다른 변형 위에 bg-accent 를 덧쓰지 않는다', () => {
    // 같은 속성의 유틸리티를 겹쳐 쓰면 빌드 CSS 순서로 승자가 바뀐다(bg-primary 가 bg-accent 를 덮음).
    const offenders = entries.filter(([path]) => !path.endsWith('Button.tsx'))
      .flatMap(([path, text]) => buttonTags(text)
        .filter((tag) => /\bbg-accent\b/.test(tag)).map((tag) => path + ': ' + tag.slice(0, 80)));
    expect(offenders).toEqual([]);
  });

  test('Button 태그 추출은 속성 안 화살표 함수(=>)·비교식의 > 에서 태그를 끊지 않는다', () => {
    const fixture = [
      '<Button onClick={() => setOpen(true)} className="bg-accent">열기</Button>',
      '<Button disabled={count > 0} className="px-2 bg-accent">세기</Button>',
      '<Button\n  onClick={() => { void go(); }}\n  className={`bg-accent ${wide ? "w-full" : ""}`}\n>가기</Button>',
      '<Button variant="accent">통과</Button>',
    ].join('\n');
    const tags = buttonTags(fixture);
    expect(tags).toHaveLength(4);
    expect(tags.filter((tag) => /\bbg-accent\b/.test(tag))).toHaveLength(3);
    expect(tags[3]).toBe('<Button variant="accent">');
  });

  test('color literals live only in tokens.css', () => {
    for (const [path, text] of entries) {
      if (path.endsWith('/tokens.css')) continue;
      expect(text, path).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    }
  });

  test('no blur, arbitrary shadows, gradients or border images', () => {
    for (const [path, text] of entries) {
      // Studio 전용 모션·표면 값은 tokens.css의 이름 있는 토큰으로만 허용한다.
      const declarationsOnly = path.endsWith('/tokens.css') ? text.replace(/--oc-studio-[^:]+:[^;]+;/g, '') : text;
      // 상세 화면 표지 흐림 위 덮개 두 개(DetailHero)만 그라디언트를 허용한다: 흐린 표지가 바탕으로 녹아들게 하는 용도(2026-12-08 사용자 결정).
      const checked = path.endsWith('/DetailHero.tsx') ? DETAIL_HERO_GRADIENTS.reduce((text, cls) => text.replace(cls, ''), declarationsOnly) : declarationsOnly;
      expect(checked, path).not.toMatch(/backdrop-blur|shadow-\[|bg-gradient|bg-linear|border-image|linear-gradient|radial-gradient/);
    }
  });

  test('inline styles carry no shadow, gradient or blur (only the Detail cover backdrop may blur)', () => {
    // 상세 화면 표지 뒤 흐림은 표지 그림을 흐린 배경이다(글래스 효과가 아님). 이것 하나만 허용한다.
    const allowed = new Set(["../screens/Detail.tsx: filter: 'blur(24px)'"]);
    let scanned = 0;
    for (const [path, text] of entries) {
      for (const match of text.matchAll(/style=\{\{([\s\S]*?)\}\}/g)) {
        scanned += 1;
        const body = match[1] ?? '';
        if (allowed.has(`${path}: ${body.trim()}`)) continue;
        expect(body, `${path}: style={{${body}}}`).not.toMatch(/shadow|gradient|blur/i);
      }
    }
    expect(scanned).toBeGreaterThan(0);
  });

  test('tailwind radius scale is overridden to the token values', () => {
    const css = entries.find(([path]) => path.endsWith('/tokens.css'))?.[1] ?? '';
    expect(css).toContain(`--radius-sm: ${RADIUS.sm}`);
    expect(css).toContain(`--radius-md: ${RADIUS.md}`);
    expect(css).toContain(`--radius-lg: ${RADIUS.lg}`);
    expect(RADIUS).toEqual({ none: '0', sm: '4px', md: '8px', lg: '12px', full: '9999px' });
  });

  test('tokens.css defines the type and weight scale with the values in tokens.ts', () => {
    const css = entries.find(([path]) => path.endsWith('/tokens.css'))?.[1] ?? '';
    for (const [name, value] of Object.entries(TYPE)) expect(css).toContain(`--oc-type-${name}: ${value};`);
    for (const [name, value] of Object.entries(WEIGHT)) expect(css).toContain(`--oc-weight-${name}: ${value};`);
  });

  test('tokens.css defines every color token with the values in tokens.ts, light and dark', () => {
    const css = entries.find(([path]) => path.endsWith('/tokens.css'))?.[1] ?? '';
    const dark = css.slice(css.indexOf('[data-theme="dark"]'));
    for (const token of Object.keys(COLORS.light) as ColorToken[]) {
      expect(css).toContain(`--oc-${token}: ${COLORS.light[token]};`);
      expect(dark).toContain(`--oc-${token}: ${COLORS.dark[token]};`);
    }
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\)/);
  });
});

describe('colors', () => {
  test('dark shell is neutral; one chromatic accent, one danger', () => {
    expect(COLORS.dark.bg).toBe('#121212');
    expect(COLORS.dark.surface).toBe('#1C1C1E');
    expect(COLORS.dark['surface-2']).toBe('#2A2A2C');
    expect(COLORS.dark.primary).toBe('#FFFFFF');
    expect(COLORS.dark.accent).toBe('#1A6CF0');
    expect(COLORS.light.accent).toBe('#1A6CF0');
    const chromatic = new Set([COLORS.light.danger, COLORS.dark.danger]);
    for (const scheme of [COLORS.light, COLORS.dark]) for (const key of ['accent', 'accent-press', 'accent-text'] as const) chromatic.add(scheme[key]);
    for (const scheme of [COLORS.light, COLORS.dark]) {
      for (const value of Object.values(scheme)) {
        if (chromatic.has(value)) continue;
        // 다크 셸의 회색은 아주 약간 푸른 기가 있다(#1C1C1E 등). 채널 차이 4 이하만 무채색으로 본다.
        const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) => Number.parseInt(value.slice(1 + at, 3 + at), 16));
        expect(Math.max(r, g, b) - Math.min(r, g, b), value).toBeLessThanOrEqual(4);
      }
    }
  });

  test('body text and action text reach 4.5:1 on the background in both themes', () => {
    for (const scheme of [COLORS.light, COLORS.dark]) {
      expect(contrast(scheme.text, scheme.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(scheme['text-2'], scheme.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(scheme['on-primary'], scheme.primary)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(scheme['on-accent'], scheme.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(scheme['on-accent'], scheme['accent-press'])).toBeGreaterThanOrEqual(4.5);
      // 강조 글자(text-accent-text)는 배경·면 위에서 작은 글자 기준 4.5:1 을 넘는다.
      for (const back of [scheme.bg, scheme.surface, scheme['surface-2']]) {
        expect(contrast(scheme['accent-text'], back), `${scheme['accent-text']} on ${back}`).toBeGreaterThanOrEqual(4.5);
      }
      // 테두리·아웃라인·체크 같은 비글자 요소는 3:1 이면 된다(WCAG 1.4.11).
      expect(contrast(scheme.accent, scheme.bg)).toBeGreaterThanOrEqual(3);
    }
  });

  test('브랜드 블루 대비 수치(2026-12-01 결정)를 지킨다', () => {
    expect(contrast('#FFFFFF', COLORS.dark.accent)).toBeCloseTo(4.7, 1);
    expect(contrast(COLORS.dark['accent-text'], COLORS.dark.bg)).toBeCloseTo(7.3, 1);
    // #1A6CF0 을 다크 위 글자로 쓰면 미달이라 accent-text 를 따로 둔다.
    expect(contrast(COLORS.dark.accent, COLORS.dark.bg)).toBeLessThan(4.5);
  });

  test('text-accent 는 쓰지 않는다: 강조 글자는 text-accent-text 로 쓴다', () => {
    const offenders = entries.filter(([, text]) => /(?<![\w-])text-accent(?![\w-])/.test(text)).map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});

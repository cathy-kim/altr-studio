import { describe, expect, test } from 'vitest';

/*
 * 왼쪽 위 앱 이름 자리와 계정 칸의 스타일은 공개 app-slot.css 에 있어야 한다. Studio 화면이 쓰는 클래스가 이 자리에 끼우는 버튼 쪽 CSS 에만 있으면
 * 아무것도 끼우지 않는 Studio 단독 빌드에서 그 CSS 가 빠져 앱 이름이 창 가장자리에 붙어 잘리고 계정 칸이 무스타일이 된다.
 */
const raw = import.meta.glob<string>(
  ['./app-slot.css', './app-slot.tsx', './AccountCell.tsx', '../screens/plugins/studio/home/HomeSidebar.tsx', '../screens/plugins/studio/work/WorkRail.tsx'],
  { query: '?raw', import: 'default', eager: true },
);
const file = (path: string): string => {
  const text = raw[path];
  if (text === undefined) throw new Error('읽지 못함: ' + path);
  return text;
};
const slotCss = file('./app-slot.css');
const uncommented = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** 규칙 하나(선택자 그대로)의 본문. 없으면 null. */
function rule(css: string, selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[\\n}])\\s*' + escaped + '\\s*\\{([^}]*)\\}').exec(uncommented(css))?.[1] ?? null;
}

/** 공개 화면이 className 으로 쓰는 자리·계정 칸 클래스. */
function usedClasses(): string[] {
  const sources = ['./app-slot.tsx', './AccountCell.tsx', '../screens/plugins/studio/home/HomeSidebar.tsx', '../screens/plugins/studio/work/WorkRail.tsx'].map(file);
  const names = new Set<string>();
  for (const source of sources) {
    for (const [, value = ''] of source.matchAll(/className="([^"]+)"/g)) {
      for (const name of value.split(/\s+/)) if (/^oc-(switch-slot|switch__app|account)/.test(name)) names.add(name);
    }
  }
  return [...names].sort();
}

describe('앱 이름 자리·계정 칸 스타일(공개 app-slot.css)', () => {
  test('공개 화면이 쓰는 자리·계정 칸 클래스는 모두 app-slot.css 에 규칙이 있다', () => {
    const used = usedClasses();
    expect(used).toEqual(expect.arrayContaining(['oc-account', 'oc-account__button', 'oc-account__menu', 'oc-account__row', 'oc-switch-slot', 'oc-switch__app']));
    const css = uncommented(slotCss);
    for (const name of used) expect(css, name).toMatch(new RegExp('\\.' + name + '(?![\\w-])'));
  });

  test('자리와 계정 칸을 쓰는 공개 컴포넌트가 app-slot.css 를 직접 가져온다', () => {
    expect(file('./app-slot.tsx')).toContain("import './app-slot.css';");
    expect(file('./AccountCell.tsx')).toContain("import './app-slot.css';");
  });

  test('전환기 없이 앱 이름만 있을 때: 버튼 글자와 같은 높이·안쪽 여백, 접힌 레일(폭 44)에서는 줄임표 없이 다 보인다', () => {
    expect(rule(slotCss, '.oc-switch-slot')).toMatch(/width:\s*204px;[^}]*margin:\s*8px 0 0 8px/);
    expect(rule(slotCss, '.oc-switch-slot[data-compact]')).toMatch(/width:\s*44px/);
    const solo = rule(slotCss, '.oc-switch__app[data-app-solo]') ?? '';
    expect(solo).toMatch(/height:\s*34px/);
    expect(solo).toMatch(/padding:\s*0 10px/);
    const compact = rule(slotCss, '.oc-switch-slot[data-compact] > .oc-switch__app[data-app-solo]') ?? '';
    expect(compact).toMatch(/overflow:\s*visible/);
    expect(compact).toMatch(/text-overflow:\s*clip/);
    expect(compact).toMatch(/padding:\s*0[;\s]/);
  });

  test('공개 CSS 주석에 다른 앱 이름을 적지 않는다', () => {
    expect(slotCss).not.toMatch(/서재|Story|World|library|world/);
  });
});

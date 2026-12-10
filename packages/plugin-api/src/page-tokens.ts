/**
 * 플러그인 화면에 넘기는 토큰 이름 계약.
 * 앱이 플러그인 화면의 :root 에 이 이름들의 지금 값을 넣고, 테마가 바뀌면 다시 넣는다.
 * 이름은 뒤에 추가만 한다. 바꾸거나 지우면 이미 나간 플러그인 화면이 깨진다(page-tokens.test.ts 가 page-tokens.contract.json 과 대조해 막는다).
 */
export const PAGE_TOKENS = [
  '--oc-bg', '--oc-surface', '--oc-surface-2', '--oc-line',
  '--oc-text', '--oc-text-2', '--oc-text-3',
  '--oc-primary', '--oc-on-primary', '--oc-accent', '--oc-accent-press', '--oc-accent-text', '--oc-on-accent', '--oc-danger',
  '--oc-font-ui', '--oc-font-mono',
  '--oc-type-2xs', '--oc-type-xs', '--oc-type-sm', '--oc-type-md', '--oc-type-base', '--oc-type-lg', '--oc-type-xl', '--oc-type-2xl',
  '--oc-weight-regular', '--oc-weight-medium', '--oc-weight-semibold', '--oc-weight-bold',
  '--radius-sm', '--radius-md', '--radius-lg',
] as const;
export type PageToken = (typeof PAGE_TOKENS)[number];

/** 앱 화면의 계산된 스타일에서 계약 토큰 값을 읽어 플러그인 화면에 넣을 :root 규칙을 만든다. 값이 없는 이름은 뺀다. */
export function pageTokenCss(style: { getPropertyValue(name: string): string }): string {
  const lines = PAGE_TOKENS.flatMap((name) => {
    const value = style.getPropertyValue(name).trim();
    return value && !/[;{}<]/.test(value) ? [`  ${name}: ${value};`] : [];
  });
  return `:root {\n${lines.join('\n')}\n}`;
}

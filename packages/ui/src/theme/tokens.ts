/** 글자 크기·굵기 스케일. tokens.css 의 --oc-type-*·--oc-weight-* 와 같아야 한다(테스트로 확인). */
export const TYPE = { '2xs': '10px', xs: '11px', sm: '12px', md: '13px', base: '14px', lg: '16px', xl: '18px', '2xl': '22px' } as const;
export const WEIGHT = { regular: '400', medium: '500', semibold: '600', bold: '700' } as const;

/** 반경은 이 값들만 쓴다. full 은 초상 전용, 칩과 버튼은 md(8px). */
export const RADIUS = { none: '0', sm: '4px', md: '8px', lg: '12px', full: '9999px' } as const;

export type ColorToken =
  | 'bg' | 'surface' | 'surface-2' | 'line' | 'text' | 'text-2' | 'text-3'
  | 'primary' | 'on-primary' | 'accent' | 'accent-press' | 'accent-text' | 'on-accent' | 'danger';

/**
 * 색은 다크 셸이 기본이다: 무채색 단계, 행동 축 흰색(primary),
 * 강조색 하나(ALTR 블루 accent, 눌림 accent-press, 다크 위 글자 accent-text), 오류 전경(danger). 라이트는 data-theme="light" 값이다.
 * tokens.css 의 값과 같아야 한다(테스트로 확인).
 */
export const COLORS: { light: Record<ColorToken, string>; dark: Record<ColorToken, string> } = {
  light: { bg: '#FFFFFF', surface: '#F5F5F5', 'surface-2': '#EBEBEB', line: '#E5E5E5', text: '#171717', 'text-2': '#525252', 'text-3': '#8A8A8A', primary: '#171717', 'on-primary': '#FFFFFF', accent: '#1A6CF0', 'accent-press': '#1558CE', 'accent-text': '#1558CE', 'on-accent': '#FFFFFF', danger: '#B91C1C' },
  dark: { bg: '#121212', surface: '#1C1C1E', 'surface-2': '#2A2A2C', line: '#2E2E31', text: '#FAFAFA', 'text-2': '#A3A3A3', 'text-3': '#737373', primary: '#FFFFFF', 'on-primary': '#121212', accent: '#1A6CF0', 'accent-press': '#1558CE', 'accent-text': '#6EA0FF', 'on-accent': '#FFFFFF', danger: '#EB3942' },
};

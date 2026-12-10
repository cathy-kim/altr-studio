/** 이름의 첫 글자(서로게이트 쌍도 한 글자로). 비면 빈 글. */
export function initialOf(text: string): string {
  return Array.from(text.trim())[0] ?? '';
}

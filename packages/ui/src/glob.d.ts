// vite 의 import.meta.glob 중 이 패키지가 쓰는 형태만 적는다(테스트의 ?raw 원문, 언어별 문구 묶음 i18n/locales/*.ts).
interface ImportMeta {
  glob<T = unknown>(pattern: string | string[], options: { query: '?raw'; import: 'default'; eager: true }): Record<string, T>;
  glob<T = unknown>(pattern: string | string[], options: { import: 'default'; eager: true }): Record<string, T>;
}

declare module '*.jpg' {
  const source: string;
  export default source;
}

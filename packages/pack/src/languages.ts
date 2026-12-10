// 팩 포맷이 받는 언어·시장 목록(의존 없음). 앱 언어 목록(@opencharacter/core 의 LOCALES)도 이 정본을 다시 내보낸다.
export const LOCALES = ['ko', 'en', 'ja', 'zh-CN', 'zh-TW'] as const;
export type Locale = typeof LOCALES[number];
export const MARKETS = ['KR', 'US', 'JP'] as const;
export type Market = typeof MARKETS[number];

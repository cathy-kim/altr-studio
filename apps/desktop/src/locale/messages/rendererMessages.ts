// 렌더러(창)에서 쓰는 데스크톱 문구. 메인의 desktopMessages 전체(언어별 400여 줄)를 창 번들에 묶지 않으려고 따로 둔다.
// 이 앱을 확장하는 빌드는 이 함수를 감싸 자기 문구 키를 더할 수 있다(RendererMessageKey).
import { registerMessages, t, type MessageParams } from '@opencharacter/core/locale';
import type { Locale } from '@opencharacter/core/locale';
import ko from './rendererMessages.ko.ts';
import en from './rendererMessages.en.ts';
import ja from './rendererMessages.ja.ts';
import zhCN from './rendererMessages.zh-CN.ts';
import zhTW from './rendererMessages.zh-TW.ts';

registerMessages('rendererMessages', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });

export type RendererMessageKey = keyof typeof ko;

export function rendererMessages(key: RendererMessageKey, params?: MessageParams, locale?: Locale): string {
  return t('rendererMessages.' + key, params, locale);
}

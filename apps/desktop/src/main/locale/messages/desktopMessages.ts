// 데스크톱 메인 문구(Studio·플러그인·팩·로그인·초안 미리보기). 이 앱을 확장하는 빌드는 이 함수를 감싸 자기 문구 키를 더할 수 있다(DesktopMessageKey).
import { registerMessages, t, type MessageParams } from '@opencharacter/core/locale';
import type { Locale } from '@opencharacter/core/locale';
import ko from './desktopMessages.ko.ts';
import en from './desktopMessages.en.ts';
import ja from './desktopMessages.ja.ts';
import zhCN from './desktopMessages.zh-CN.ts';
import zhTW from './desktopMessages.zh-TW.ts';

registerMessages('desktopMessages', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });

export type DesktopMessageKey = keyof typeof ko;

export function desktopMessages(key: DesktopMessageKey, params?: MessageParams, locale?: Locale): string {
  return t('desktopMessages.' + key, params, locale);
}

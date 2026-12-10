// node 패키지 문구(AI 연결·로그인·플러그인 실행·팩 파일·참고자료·초안). 이 패키지를 확장하는 앱은 이 함수를 감싸 자기 문구 키를 더할 수 있다(NodeMessageKey).
import { registerMessages, t, type MessageParams } from '../runtime.ts';
import type { Locale } from '../settings.ts';
import ko from './nodeMessages.ko.ts';
import en from './nodeMessages.en.ts';
import ja from './nodeMessages.ja.ts';
import zhCN from './nodeMessages.zh-CN.ts';
import zhTW from './nodeMessages.zh-TW.ts';

registerMessages('nodeMessages', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });

export type NodeMessageKey = keyof typeof ko;

export function nodeMessages(key: NodeMessageKey, params?: MessageParams, locale?: Locale): string {
  return t('nodeMessages.' + key, params, locale);
}

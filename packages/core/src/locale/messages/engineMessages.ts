// 엔진 오류 문구(플러그인·에이전트·MCP·AI 연결·로그인·팩 검사·zip). 확장하는 앱은 자기 문구를 따로 등록한다.
import { registerMessages, t, type MessageParams } from '../runtime.ts';
import type { Locale } from '../settings.ts';
import ko from './engineMessages.ko.ts';
import en from './engineMessages.en.ts';
import ja from './engineMessages.ja.ts';
import zhCN from './engineMessages.zh-CN.ts';
import zhTW from './engineMessages.zh-TW.ts';

registerMessages('engineMessages', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });

export function engineMessages(key: keyof typeof ko, params?: MessageParams, locale?: Locale): string {
  return t('engineMessages.' + key, params, locale);
}

export class EngineMessageError extends Error {
  constructor(readonly key: keyof typeof ko, readonly params?: MessageParams) {
    super();
  }

  override get message(): string {
    return engineMessages(this.key, this.params);
  }
}

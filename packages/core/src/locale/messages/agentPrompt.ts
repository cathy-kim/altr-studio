// 에이전트·연결부가 모델에 넘기는 프롬프트 문구: 대화 기록을 한 덩어리로 넘길 때의 이름표와 신뢰 경계(<untrusted>) 규칙.
// 대화 프롬프트를 조립하는 다른 모듈도 이 키를 같이 쓸 수 있다(AgentPromptKey).
import { registerMessages, t, type MessageParams } from '../runtime.ts';
import type { Locale } from '../settings.ts';
import en from './agentPrompt.en.ts';
import ja from './agentPrompt.ja.ts';
import ko from './agentPrompt.ko.ts';
import zhCN from './agentPrompt.zh-CN.ts';
import zhTW from './agentPrompt.zh-TW.ts';

registerMessages('agentPrompt', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });

export type AgentPromptKey = keyof typeof ko;

export function agentPromptText(locale: Locale = 'ko') {
  return (key: AgentPromptKey, params?: MessageParams) => t('agentPrompt.' + key, params, locale);
}

export type AgentPromptText = ReturnType<typeof agentPromptText>;

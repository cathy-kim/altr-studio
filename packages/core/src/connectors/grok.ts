import { GROK } from '../auth/device-code.ts';
import { createOpenAICompatibleConnector, type OpenAICompatibleOptions } from './openai-compatible.ts';
import type { Connector, FetchLike, TokenSource } from './types.ts';

/**
 * Grok 구독 연결부. xAI API 는 OpenAI 호환 형식이다.
 *
 * reasoning_effort 기본값은 'low' 다. grok-4.7 은 값을 주지 않으면 첫 글자 전에 오래 생각한다.
 * 실측(2026-11-25, 팩 대화 실제 요청 7.5KB): 미지정 첫 글자 53.3초 → low 9.3초.
 * grok-4.7 은 'none' 을 받지 않는다(400).
 */
export function createGrokConnector(options: {
  tokens: TokenSource;
  fetch?: FetchLike;
  reasoningEffort?: OpenAICompatibleOptions['reasoningEffort'];
}): Connector {
  return createOpenAICompatibleConnector({
    id: 'grok',
    baseUrl: GROK.baseUrl,
    tokens: options.tokens,
    reasoningEffort: options.reasoningEffort ?? 'low',
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
}

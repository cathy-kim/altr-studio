import type { ConnectionId } from '@opencharacter/core/studio';

/** 연결마다 기본으로 쓰는 모델. 직접 API(openai-compatible)는 사용자가 고른 모델을 쓴다(빈 값). */
export const DEFAULT_MODELS: Record<ConnectionId, string> = {
  chatgpt: 'gpt-6.1-sol', grok: 'grok-4.7', claude: 'sonnet', 'openai-compatible': '',
};

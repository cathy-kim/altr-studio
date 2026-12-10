import { createOpenAICompatibleConnector } from './openai-compatible.ts';
import type { Connector, FetchLike, TokenSource } from './types.ts';

export const GEMINI_PRESET = {
  id: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
} as const;

export function createGeminiConnector(options: { tokens: TokenSource; fetch?: FetchLike }): Connector {
  return createOpenAICompatibleConnector({
    id: GEMINI_PRESET.id,
    baseUrl: GEMINI_PRESET.baseUrl,
    tokens: options.tokens,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
}

import { engineMessages } from '../locale/messages/engineMessages.ts';
import type { ProviderId } from '@brnd-corp/altr-pack';
import { createOpenAICompatibleConnector } from './openai-compatible.ts';
import { parseSse } from './sse.ts';
import {
  ConnectorError, defaultFetch, errorFromFailedBody, errorFromResponse,
  type ChatEvent, type FetchInit, type ChatMessage, type Connector, type FetchLike, type TokenSource, type ToolCall, type Usage,
} from './types.ts';
import { GEMINI_PRESET } from './gemini.ts';

export const ANTHROPIC_PRESET = {
  id: 'anthropic',
  baseUrl: 'https://api.anthropic.com/v1',
} as const;

export interface AnthropicConnectorOptions {
  id?: ProviderId;
  baseUrl?: string;
  tokens: TokenSource;
  fetch?: FetchLike;
  maxTokens?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** tool_use.input 은 객체만 받는다. 깨진 인수·문자열이 기록에 남아도 그 뒤 요청이 매번 400 이 되지 않게 {} 로 바꾼다. */
function toolCallArguments(call: ToolCall): Record<string, unknown> {
  if (call.rawArguments !== undefined) {
    try {
      const parsed = JSON.parse(call.rawArguments) as unknown;
      if (isRecord(parsed)) return parsed;
    } catch { /* 아래로 */ }
  }
  return isRecord(call.input) ? call.input : {};
}

type Block = Record<string, unknown>;

/**
 * 응답 하나의 content 블록 원본(thinking 포함)을 tool_use id 로 잠시 보관한다.
 * thinking 이 켜진 모델(Claude 5 계열은 기본으로 켜짐)은 tool_result 와 함께 앞 턴의 thinking 블록을 돌려보내면 추론을 이어 쓴다.
 * 빼고 보내도 되지만, 보낼 때는 원본 그대로여야 하고 가운데만 빼면 안 된다. 그래서 tool 턴은 thinking 유무와 상관없이
 * 응답 원본 블록 순서를 그대로 보관해 다시 조립한다. 대화 기록(ChatMessage)에는 thinking 을 두지 않는다.
 * 앱을 다시 켜 보관본이 없으면 기록에서 조립한다(thinking 없음).
 */
const TURN_BLOCKS_LIMIT = 256;
const turnBlocks = new Map<string, Block[]>();

function rememberTurn(blocks: Block[]): void {
  const ids = blocks.filter(b => b.type === 'tool_use').map(b => b.id).filter((id): id is string => typeof id === 'string');
  if (ids.length === 0) return;
  for (const id of ids) {
    turnBlocks.delete(id);
    turnBlocks.set(id, blocks);
  }
  while (turnBlocks.size > TURN_BLOCKS_LIMIT) {
    const oldest = turnBlocks.keys().next().value;
    if (oldest === undefined) break;
    turnBlocks.delete(oldest);
  }
}

/** 보관본의 tool_use id 가 이 메시지의 호출과 같을 때만 원본 블록을 쓴다. */
function rememberedTurn(calls: ToolCall[]): Block[] | undefined {
  const first = calls[0];
  if (!first) return undefined;
  const blocks = turnBlocks.get(first.id);
  if (!blocks) return undefined;
  const ids = blocks.filter(b => b.type === 'tool_use').map(b => b.id);
  if (ids.length !== calls.length || calls.some((c, i) => ids[i] !== c.id)) return undefined;
  return blocks;
}

/** 시험용: 보관본을 비운다. */
export function clearAnthropicTurnBlocks(): void {
  turnBlocks.clear();
}

/** 스트림 중 error 이벤트의 type 을 HTTP 상태로 옮긴다. 서버 문장은 옮기지 않는다. */
const STREAM_ERROR_STATUS: Record<string, number> = {
  invalid_request_error: 400, authentication_error: 401, billing_error: 402, permission_error: 403,
  not_found_error: 404, request_too_large: 413, rate_limit_error: 429, api_error: 500, overloaded_error: 529,
};

/** Anthropic 은 크레딧이 모자라면 400 으로 답한다. 표시만 찾고 본문 글은 메시지에 옮기지 않는다. */
const ANTHROPIC_CREDITS = /credit balance is too low|billing_error/i;

/** fetch 하고, 실패 응답을 Anthropic 상태에 맞게 분류한다(529 과부하는 한도, 400 크레딧 부족은 크레딧 소진). */
async function fetchAnthropic(fetchImpl: FetchLike, url: string, init: FetchInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch (error) {
    if (error instanceof ConnectorError) throw error;
    throw new ConnectorError('network', engineMessages('couldNotConnectToTheServer'));
  }
  if (response.ok) return response;
  if (response.status === 529) {
    const resetAt = errorFromResponse(response).resetAt;
    throw new ConnectorError('rate_limit', engineMessages('usageLimitReachedHttp', { status: 529 }), 529, resetAt);
  }
  const body = await response.text().catch(() => '');
  if ((response.status === 400 || response.status === 402) && ANTHROPIC_CREDITS.test(body.slice(0, 4_096))) {
    throw new ConnectorError('rate_limit', engineMessages('creditsExhaustedHttp', { status: response.status }), response.status);
  }
  throw errorFromFailedBody(response, body);
}

/**
 * ChatMessage 목록을 Anthropic Messages API 형식으로 변환한다.
 * - assistant: content 블록 배열(text + tool_use)
 * - tool: user 역할의 tool_result 블록으로, 연속된 tool 메시지는 하나의 user 메시지로 합친다
 */
function convertMessages(messages: ChatMessage[]): Array<{ role: string; content: unknown }> {
  const result: Array<{ role: string; content: unknown }> = [];

  // tool_result 블록을 모아 하나의 user 메시지로 만들기 위한 버퍼
  let pendingToolResults: Array<{ type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }> = [];

  const flushToolResults = (): void => {
    if (pendingToolResults.length === 0) return;
    result.push({ role: 'user', content: pendingToolResults });
    pendingToolResults = [];
  };

  for (const msg of messages) {
    if (msg.role === 'user') {
      flushToolResults();
      // 빈 content 는 API 가 거절한다.
      if (msg.content !== '') result.push({ role: 'user', content: msg.content });
    } else if (msg.role === 'tool') {
      pendingToolResults.push({
        type: 'tool_result',
        tool_use_id: msg.toolCallId,
        content: msg.content,
        ...(msg.isError ? { is_error: true } : {}),
      });
    } else if (msg.role === 'assistant') {
      flushToolResults();
      const remembered = rememberedTurn(msg.toolCalls ?? []);
      if (remembered) {
        result.push({ role: 'assistant', content: remembered });
        continue;
      }
      const contentBlocks: Array<Record<string, unknown>> = [];
      // 텍스트가 있으면 text 블록 추가
      if (msg.content !== '') {
        contentBlocks.push({ type: 'text', text: msg.content });
      }
      // tool_use 블록 추가
      for (const call of msg.toolCalls ?? []) {
        contentBlocks.push({
          type: 'tool_use',
          id: call.id,
          name: call.name,
          input: toolCallArguments(call),
        });
      }
      // 첫 글자 전에 끊긴 응답처럼 빈 assistant 는 건너뛴다(빈 content 배열은 400).
      if (contentBlocks.length > 0) result.push({ role: 'assistant', content: contentBlocks });
    }
  }

  flushToolResults();
  return result;
}

/** tool_use 블록이 완성될 때 보관하는 임시 구조 */
interface PendingToolUse {
  id: string;
  name: string;
  jsonAccumulator: string;
}

/** Anthropic Messages API 스트리밍 연결부. */
export function createAnthropicConnector(options: AnthropicConnectorOptions): Connector {
  const fetchImpl = options.fetch ?? defaultFetch();
  const baseUrl = (options.baseUrl ?? ANTHROPIC_PRESET.baseUrl).replace(/\/+$/, '');
  const url = `${baseUrl}/messages`;
  // thinking 이 기본으로 켜진 모델은 thinking 도 이 한도를 쓴다.
  const maxTokens = options.maxTokens ?? 32_000;

  return {
    id: options.id ?? 'openai-compatible',
    async *stream(req, signal?): AsyncIterable<ChatEvent> {
      const { accessToken } = await options.tokens.get();

      const body = JSON.stringify({
        model: req.model,
        max_tokens: maxTokens,
        stream: true,
        ...(req.system !== '' ? { system: req.system } : {}),
        messages: convertMessages(req.messages),
        ...(req.tools && req.tools.length > 0
          ? {
              tools: req.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                input_schema: tool.inputSchema,
              })),
            }
          : {}),
      });

      const response = await fetchAnthropic(fetchImpl, url, {
        method: 'POST',
        headers: {
          'x-api-key': accessToken,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
          'accept': 'text/event-stream',
        },
        body,
        ...(signal ? { signal } : {}),
      });

      if (!response.body) throw new ConnectorError('unknown', engineMessages('emptyResponseBody'));

      let usage: Usage | undefined;
      let inputTokens: number | undefined;
      let outputTokens: number | undefined;
      let completed = false;
      let stopReason: string | undefined;
      // 블록 인덱스 -> 응답 원본 블록(thinking·text·tool_use). tool 연속 턴에 그대로 돌려보낸다.
      const rawBlocks = new Map<number, Block>();

      // 블록 인덱스 -> PendingToolUse 맵
      const pendingToolUseMap = new Map<number, PendingToolUse>();
      // 완성된 순서를 유지하기 위한 배열(블록 인덱스, PendingToolUse)
      const completedToolUses: Array<{ index: number; tool: PendingToolUse }> = [];

      for await (const event of parseSse(response.body)) {
        const eventType = event.event;

        // error 이벤트 처리
        if (eventType === 'error') {
          let parsed: unknown;
          try { parsed = JSON.parse(event.data); } catch { /* 무시 */ }
          const kind = isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.type === 'string'
            ? parsed.error.type
            : 'error';
          // 메시지에 서버 본문을 그대로 넣지 않는다(토큰이 섞일 수 있음). 과부하·한도는 rate_limit 로 본다.
          const status = STREAM_ERROR_STATUS[kind] ?? 500;
          if (kind === 'rate_limit_error' || kind === 'overloaded_error') {
            throw new ConnectorError('rate_limit', engineMessages('usageLimitReachedHttp', { status }), status);
          }
          if (kind === 'billing_error') throw new ConnectorError('rate_limit', engineMessages('creditsExhaustedHttp', { status }), status);
          if (kind === 'authentication_error' || kind === 'permission_error') {
            throw new ConnectorError('auth', engineMessages('authenticationDeniedHttp', { status }), status);
          }
          throw new ConnectorError('unknown', engineMessages('requestFailedHttp', { status }), status);
        }

        if (eventType === 'message_start') {
          let parsed: unknown;
          try { parsed = JSON.parse(event.data); } catch { continue; }
          if (isRecord(parsed) && isRecord(parsed.message) && isRecord(parsed.message.usage)) {
            const v = parsed.message.usage.input_tokens;
            if (typeof v === 'number') inputTokens = v;
          }
          continue;
        }

        if (eventType === 'content_block_start') {
          let parsed: unknown;
          try { parsed = JSON.parse(event.data); } catch { continue; }
          if (!isRecord(parsed)) continue;
          const index = typeof parsed.index === 'number' ? parsed.index : 0;
          const block = isRecord(parsed.content_block) ? parsed.content_block : {};
          if (block.type === 'tool_use') {
            const id = typeof block.id === 'string' ? block.id : '';
            const name = typeof block.name === 'string' ? block.name : '';
            pendingToolUseMap.set(index, { id, name, jsonAccumulator: '' });
            rawBlocks.set(index, { type: 'tool_use', id, name, input: {} });
          } else if (block.type === 'thinking') {
            rawBlocks.set(index, { type: 'thinking', thinking: typeof block.thinking === 'string' ? block.thinking : '', signature: typeof block.signature === 'string' ? block.signature : '' });
          } else if (block.type === 'redacted_thinking') {
            rawBlocks.set(index, { ...block });
          } else if (block.type === 'text') {
            rawBlocks.set(index, { type: 'text', text: typeof block.text === 'string' ? block.text : '' });
          }
          continue;
        }

        if (eventType === 'content_block_delta') {
          let parsed: unknown;
          try { parsed = JSON.parse(event.data); } catch { continue; }
          if (!isRecord(parsed)) continue;
          const index = typeof parsed.index === 'number' ? parsed.index : 0;
          const delta = isRecord(parsed.delta) ? parsed.delta : {};

          const raw = rawBlocks.get(index);
          if (delta.type === 'text_delta' && typeof delta.text === 'string') {
            if (raw?.type === 'text') raw.text = String(raw.text) + delta.text;
            yield { type: 'text', delta: delta.text };
          } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
            if (raw?.type === 'thinking') raw.thinking = String(raw.thinking) + delta.thinking;
          } else if (delta.type === 'signature_delta' && typeof delta.signature === 'string') {
            if (raw?.type === 'thinking') raw.signature = String(raw.signature) + delta.signature;
          } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
            const pending = pendingToolUseMap.get(index);
            if (pending) {
              pending.jsonAccumulator += delta.partial_json;
            }
          }
          continue;
        }

        if (eventType === 'content_block_stop') {
          let parsed: unknown;
          try { parsed = JSON.parse(event.data); } catch { continue; }
          if (!isRecord(parsed)) continue;
          const index = typeof parsed.index === 'number' ? parsed.index : 0;
          const pending = pendingToolUseMap.get(index);
          if (pending) {
            completedToolUses.push({ index, tool: pending });
            pendingToolUseMap.delete(index);
          }
          continue;
        }

        if (eventType === 'message_delta') {
          let parsed: unknown;
          try { parsed = JSON.parse(event.data); } catch { continue; }
          if (isRecord(parsed) && isRecord(parsed.usage)) {
            const v = parsed.usage.output_tokens;
            if (typeof v === 'number') outputTokens = v;
          }
          if (isRecord(parsed) && isRecord(parsed.delta) && typeof parsed.delta.stop_reason === 'string') {
            stopReason = parsed.delta.stop_reason;
          }
          continue;
        }

        if (eventType === 'message_stop') {
          completed = true;
          break;
        }
      }

      if (!completed) {
        throw new ConnectorError('network', engineMessages('theConnectionClosedBeforeTheResponseFinished'));
      }

      // 한도(max_tokens)에 잘린 응답은 마지막 tool_use 인수가 미완성일 수 있다. 그런 호출은 실행하지 않고 버린다.
      const truncated = stopReason === 'max_tokens' || stopReason === 'model_context_window_exceeded';
      for (const [index, tool] of pendingToolUseMap) completedToolUses.push({ index, tool });
      completedToolUses.sort((a, b) => a.index - b.index);
      const calls: Array<{ id: string; name: string; input: Record<string, unknown> }> = [];
      let keepTurn = true;
      for (const { index, tool } of completedToolUses) {
        let input: Record<string, unknown> | undefined;
        if (tool.jsonAccumulator.trim() === '') {
          input = truncated ? undefined : {};
        } else {
          try {
            const parsed = JSON.parse(tool.jsonAccumulator) as unknown;
            input = isRecord(parsed) ? parsed : undefined;
          } catch { input = undefined; }
        }
        // 객체가 아닌 인수는 truncated 가 아니어도 실행·기록하지 않는다(다음 요청이 400 이 된다).
        if (input === undefined) {
          rawBlocks.delete(index);
          // 맨 뒤가 잘린 경우가 아니면 가운데 블록이 빠져 원본 순서가 깨진다. 그런 턴은 보관하지 않는다.
          if (!truncated) keepTurn = false;
          continue;
        }
        const raw = rawBlocks.get(index);
        if (raw) raw.input = input;
        calls.push({ id: tool.id, name: tool.name, input });
      }
      // 빈 text 블록은 입력으로 거절될 수 있어 뺀다.
      if (keepTurn) rememberTurn([...rawBlocks.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b).filter(b => !(b.type === 'text' && b.text === '')));
      for (const call of calls) yield { type: 'tool_call', ...call };

      if (inputTokens !== undefined || outputTokens !== undefined) {
        usage = {
          ...(inputTokens !== undefined ? { input: inputTokens } : {}),
          ...(outputTokens !== undefined ? { output: outputTokens } : {}),
        };
      }
      yield usage ? { type: 'done', usage } : { type: 'done' };
    },
  };
}

/**
 * baseUrl 에 따라 Anthropic 또는 OpenAI 호환 연결부를 고른다.
 * id 는 항상 'openai-compatible' 로 고정해 플러그인 실행의 연결 id 검사를 통과한다.
 */
export function createDirectApiConnector(options: {
  baseUrl: string;
  tokens: TokenSource;
  fetch?: FetchLike;
}): Connector {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  if (baseUrl === ANTHROPIC_PRESET.baseUrl.replace(/\/+$/, '')) {
    return createAnthropicConnector({
      id: 'openai-compatible',
      baseUrl,
      tokens: options.tokens,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
  }
  return createOpenAICompatibleConnector({
    id: 'openai-compatible',
    baseUrl,
    tokens: options.tokens,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
}

/**
 * baseUrl 이 알려진 프리셋 주소면 그 프리셋 이름을 반환한다.
 */
export function directApiPreset(baseUrl: string | undefined): 'gemini' | 'anthropic' | undefined {
  if (baseUrl === undefined) return undefined;
  const normalized = baseUrl.replace(/\/+$/, '');
  if (normalized === ANTHROPIC_PRESET.baseUrl.replace(/\/+$/, '')) return 'anthropic';
  if (normalized === GEMINI_PRESET.baseUrl.replace(/\/+$/, '')) return 'gemini';
  return undefined;
}

/** 직접 API 연결의 상태 한 줄. 프리셋이면 공급자 이름을 앞에 붙인다(registry·engine 이 같이 쓴다). */
export function directApiDetail(baseUrl: string, model: string): string {
  const preset = directApiPreset(baseUrl);
  const label = preset === 'anthropic' ? 'Claude · ' : preset === 'gemini' ? 'Gemini · ' : '';
  return label + baseUrl + ' · ' + model;
}

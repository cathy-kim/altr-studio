import { engineMessages } from '../locale/messages/engineMessages.ts';
import type { ProviderId } from '@brnd-corp/altr-pack';
import { parseSse } from './sse.ts';
import {
  ConnectorError, defaultFetch, errorFromFailedBody, errorFromFailedResponse, fetchOk,
  type ChatEvent, type ChatMessage, type ChatRequest, type Connector, type FetchInit, type FetchLike, type TokenSource, type ToolCall, type Usage,
} from './types.ts';

export interface OpenAICompatibleOptions {
  id?: ProviderId;
  baseUrl: string;
  tokens: TokenSource;
  fetch?: FetchLike;
  /** 추론 모델의 생각 강도. 주면 요청 본문에 reasoning_effort 로 싣는다. */
  reasoningEffort?: 'low' | 'medium' | 'high';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface ToolCallPart {
  index: number;
  id?: string;
  name?: string;
  arguments?: string;
}

interface PendingToolCall {
  id: string;
  name: string;
  arguments: string;
}

function readToolCallParts(delta: Record<string, unknown>): ToolCallPart[] {
  if (!Array.isArray(delta.tool_calls)) return [];
  const parts: ToolCallPart[] = [];
  for (const item of delta.tool_calls) {
    if (!isRecord(item)) continue;
    const index = typeof item.index === 'number' ? item.index : 0;
    const fn = isRecord(item.function) ? item.function : {};
    parts.push({
      index,
      ...(typeof item.id === 'string' ? { id: item.id } : {}),
      ...(typeof fn.name === 'string' ? { name: fn.name } : {}),
      ...(typeof fn.arguments === 'string' ? { arguments: fn.arguments } : {}),
    });
  }
  return parts;
}

function parseArguments(raw: string): unknown {
  if (raw.trim() === '') return {};
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function functionArguments(call: ToolCall): string {
  if (call.rawArguments !== undefined) return call.rawArguments;
  const serialized = JSON.stringify(call.input);
  return serialized === undefined ? 'null' : serialized;
}

function serializeMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === 'tool') {
    return { role: 'tool', tool_call_id: message.toolCallId, content: message.content };
  }
  if (message.role === 'user') return message;
  return {
    role: 'assistant',
    content: message.content,
    ...(message.toolCalls !== undefined && message.toolCalls.length > 0
      ? {
          tool_calls: message.toolCalls.map((call) => ({
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: functionArguments(call) },
          })),
        }
      : {}),
  };
}

function readChunk(data: string): { delta?: string; usage?: Usage; toolCalls?: ToolCallPart[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return {};
  }
  if (!isRecord(parsed)) return {};
  const out: { delta?: string; usage?: Usage; toolCalls?: ToolCallPart[] } = {};
  const first: unknown = Array.isArray(parsed.choices) ? parsed.choices[0] : undefined;
  const deltaRecord = isRecord(first) && isRecord(first.delta) ? first.delta : undefined;
  const delta = deltaRecord?.content;
  if (typeof delta === 'string' && delta !== '') out.delta = delta;
  if (deltaRecord) {
    const toolCalls = readToolCallParts(deltaRecord);
    if (toolCalls.length > 0) out.toolCalls = toolCalls;
  }
  if (isRecord(parsed.usage)) {
    const { prompt_tokens: input, completion_tokens: output } = parsed.usage;
    out.usage = {
      ...(typeof input === 'number' ? { input } : {}),
      ...(typeof output === 'number' ? { output } : {}),
    };
  }
  return out;
}

/**
 * reasoning_effort 를 실어 보낸다. 모델이 이 값을 받지 않는다고 400 으로 답하면(예: grok-4.20 계열)
 * 값을 빼고 한 번 다시 보내고 onRejected 로 알린다. 다른 400 은 그대로 오류다(무효 키면 auth).
 */
async function sendWithEffort(
  fetch: FetchLike,
  url: string,
  init: (effort: OpenAICompatibleOptions['reasoningEffort']) => FetchInit,
  effort: NonNullable<OpenAICompatibleOptions['reasoningEffort']>,
  onRejected: () => void,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init(effort));
  } catch (error) {
    if (error instanceof ConnectorError) throw error;
    throw new ConnectorError('network', engineMessages('couldNotConnectToTheServer'));
  }
  if (response.ok) return response;
  if (response.status !== 400) throw await errorFromFailedResponse(response);
  const detail = await response.text().catch(() => '');
  if (!/reasoning.?effort/i.test(detail)) throw errorFromFailedBody(response, detail);
  onRejected();
  return fetchOk(fetch, url, init(undefined));
}

/** OpenAI 호환 chat/completions 스트리밍 연결부. OpenRouter, Ollama, xAI 가 이 형식을 쓴다. */
export function createOpenAICompatibleConnector(options: OpenAICompatibleOptions): Connector {
  const fetch = options.fetch ?? defaultFetch();
  const url = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  /** reasoning_effort 를 거절한 모델. 연결부가 살아 있는 동안 다시 싣지 않는다. */
  const effortRejected = new Set<string>();

  return {
    id: options.id ?? 'openai-compatible',
    async *stream(req: ChatRequest, signal?: AbortSignal): AsyncIterable<ChatEvent> {
      const { accessToken } = await options.tokens.get();
      const body = (effort: OpenAICompatibleOptions['reasoningEffort']): string => JSON.stringify({
        model: req.model,
        stream: true,
        ...(effort ? { reasoning_effort: effort } : {}),
        messages: [{ role: 'system', content: req.system }, ...req.messages.map(serializeMessage)],
        ...(req.tools && req.tools.length > 0
          ? {
              tools: req.tools.map((tool) => ({
                type: 'function',
                function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
              })),
            }
          : {}),
      });
      const init = (effort: OpenAICompatibleOptions['reasoningEffort']): FetchInit => ({
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: body(effort),
        ...(signal ? { signal } : {}),
      });
      const wanted = req.reasoningEffort ?? options.reasoningEffort;
      const effort = wanted && !effortRejected.has(req.model) ? wanted : undefined;
      const response = effort ? await sendWithEffort(fetch, url, init, effort, () => effortRejected.add(req.model)) : await fetchOk(fetch, url, init(undefined));
      if (!response.body) throw new ConnectorError('unknown', engineMessages('emptyResponseBody'));

      let usage: Usage | undefined;
      let completed = false;
      const pending = new Map<number, PendingToolCall>();
      for await (const event of parseSse(response.body)) {
        if (event.data === '[DONE]') { completed = true; break; }
        const chunk = readChunk(event.data);
        if (chunk.usage) usage = chunk.usage;
        if (chunk.delta !== undefined) yield { type: 'text', delta: chunk.delta };
        for (const part of chunk.toolCalls ?? []) {
          const call = pending.get(part.index) ?? { id: '', name: '', arguments: '' };
          if (part.id) call.id = part.id;
          if (part.name) call.name += part.name;
          if (part.arguments) call.arguments += part.arguments;
          pending.set(part.index, call);
        }
      }
      if (!completed) throw new ConnectorError('network', engineMessages('theConnectionClosedBeforeTheResponseFinished'));
      for (const [index, call] of [...pending.entries()].sort((a, b) => a[0] - b[0])) {
        if (call.name === '') continue;
        yield { type: 'tool_call', id: call.id || `call_${index}`, name: call.name, input: parseArguments(call.arguments) };
      }
      yield usage ? { type: 'done', usage } : { type: 'done' };
    },
  };
}

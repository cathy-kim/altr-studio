import { engineMessages } from '../locale/messages/engineMessages.ts';
import { CHATGPT } from '../auth/chatgpt.ts';
import { CHATGPT_AGENT, chatgptAgentClientId } from '../auth/chatgpt-agent.ts';
import { isRecord } from '../auth/oauth.ts';
import { parseSse } from './sse.ts';
import {
  ConnectorError, defaultFetch, errorFromFailedBody, errorFromFailedResponse, errorFromResponse,
  type ChatEvent, type ChatMessage, type ChatRequest, type Connector, type FetchLike, type TokenSource, type ToolCall, type Usage,
} from './types.ts';

function readUsage(response: unknown): Usage | undefined {
  const usage = isRecord(response) ? response.usage : undefined;
  if (!isRecord(usage)) return undefined;
  const { input_tokens: input, output_tokens: output } = usage;
  return {
    ...(typeof input === 'number' ? { input } : {}),
    ...(typeof output === 'number' ? { output } : {}),
  };
}

/** 완료된 function_call 출력 항목을 tool_call 이벤트로 옮긴다. arguments 가 JSON 이 아니면 원문을 input 으로 둔다. */
function readFunctionCall(item: unknown): ChatEvent | undefined {
  if (!isRecord(item) || item.type !== 'function_call') return undefined;
  const { call_id: callId, name, arguments: args } = item;
  if (typeof callId !== 'string' || typeof name !== 'string') return undefined;
  let input: unknown = typeof args === 'string' ? args : {};
  if (typeof args === 'string') {
    try {
      input = args === '' ? {} : JSON.parse(args);
    } catch {
      input = args;
    }
  }
  return { type: 'tool_call', id: callId, name, input };
}

function functionArguments(call: ToolCall): string {
  if (call.rawArguments !== undefined) return call.rawArguments;
  const serialized = JSON.stringify(call.input);
  return serialized === undefined ? 'null' : serialized;
}

function messageItem(message: Extract<ChatMessage, { role: 'user' | 'assistant' }>): Record<string, unknown> {
  return {
    type: 'message',
    role: message.role,
    content: [{ type: message.role === 'user' ? 'input_text' : 'output_text', text: message.content }],
  };
}

function serializeMessage(message: ChatMessage): Record<string, unknown>[] {
  if (message.role === 'tool') {
    return [{ type: 'function_call_output', call_id: message.toolCallId, output: message.content }];
  }
  if (message.role === 'user') return [messageItem(message)];
  const items: Record<string, unknown>[] = [];
  if (message.content !== '' || message.toolCalls === undefined || message.toolCalls.length === 0) {
    items.push(messageItem(message));
  }
  for (const call of message.toolCalls ?? []) {
    items.push({ type: 'function_call', call_id: call.id, name: call.name, arguments: functionArguments(call) });
  }
  return items;
}

/**
 * 계정 모델 목록(/models 응답)에서 쓸 모델을 고른다. 요청한 모델이 목록에 있으면 그대로,
 * 없으면 화면에 보이는(visibility: list) 모델 중 priority 가 가장 작은 것, 그것도 없으면 목록의 첫 모델.
 * 목록을 읽지 못하면 undefined.
 */
export function pickChatGPTModel(catalog: unknown, wanted: string): string | undefined {
  const models = isRecord(catalog) && Array.isArray(catalog.models) ? catalog.models.filter(isRecord) : [];
  const usable = models.filter((m): m is Record<string, unknown> & { slug: string } => typeof m.slug === 'string' && m.slug !== '');
  if (usable.some(m => m.slug === wanted)) return wanted;
  const rank = (m: Record<string, unknown>) => (typeof m.priority === 'number' ? m.priority : Number.MAX_SAFE_INTEGER);
  const listed = usable.filter(m => m.visibility === 'list').sort((a, b) => rank(a) - rank(b));
  return (listed[0] ?? [...usable].sort((a, b) => rank(a) - rank(b))[0])?.slug;
}

/** 400 본문이 "이 계정이 쓸 수 없는 모델"을 뜻하는 표시(2026-12-11 실측: model_not_found / model_not_in_accessible_catalog). */
const MODEL_UNAVAILABLE = /model_not_found|model_not_in_accessible_catalog|model[^"]{0,40}not (?:found|supported|available)/i;
/** 에이전트 토큰의 구독 사용량 한도 오류 코드. 상태와 무관하게 구독 한도(429)로 다룬다. */
const AGENT_USAGE_LIMIT = /subscription_sharing_usage_limit_exceeded/;
/** 바꾼 모델을 기억하는 시간. 요금제가 바뀌면 원래 모델로 돌아가게 한다. */
const SUBSTITUTE_TTL_MS = 60 * 60_000;

/** 계정이 쓸 수 없는 모델이라 거절된 경우. 원래 오류를 들고 있다. */
class ModelUnavailable extends Error {
  constructor(readonly original: ConnectorError) { super(original.message); }
}

/**
 * ChatGPT 구독 연결부(Responses 형식). 에이전트 로그인 토큰(clientId 있음)은 api.openai.com 의 Responses API 로,
 * 예전 토큰은 chatgpt.com 구독 백엔드로 보낸다.
 */
export function createChatGPTConnector(options: { tokens: TokenSource; fetch?: FetchLike }): Connector {
  const fetch = options.fetch ?? defaultFetch();
  // 계정이 쓸 수 없는 모델(400)을 목록 기본 모델로 바꿔 성공한 기록. 계정·요청 모델마다 두고 한 시간 뒤 다시 원래 모델을 시도한다.
  const substitutes = new Map<string, { model: string; at: number }>();

  function headers(accessToken: string, accountId: string | undefined): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      ...(accountId !== undefined ? { 'chatgpt-account-id': accountId } : {}),
      originator: 'codex_cli_rs',
    };
  }

  async function catalogModel(accessToken: string, accountId: string | undefined, wanted: string, signal?: AbortSignal): Promise<string | undefined> {
    try {
      const url = `${CHATGPT.baseUrl}/models?client_version=${encodeURIComponent(CHATGPT.clientVersion)}`;
      const response = await fetch(url, { method: 'GET', headers: headers(accessToken, accountId), ...(signal ? { signal } : {}) });
      if (!response.ok) return undefined;
      return pickChatGPTModel(await response.json(), wanted);
    } catch {
      return undefined;
    }
  }

  async function open(
    model: string, req: ChatRequest, accessToken: string, accountId: string | undefined, agent: boolean, signal?: AbortSignal,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(agent ? CHATGPT_AGENT.responsesUrl : `${CHATGPT.baseUrl}/responses`, {
        method: 'POST',
        headers: agent
          ? { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' }
          : {
            ...headers(accessToken, accountId),
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
            'OpenAI-Beta': 'responses=experimental',
          },
        body: JSON.stringify({
          model,
          instructions: req.system,
          input: req.messages.flatMap(serializeMessage),
          stream: true,
          store: false,
          ...(req.tools !== undefined && req.tools.length > 0
            ? {
              tools: req.tools.map((tool) => ({
                type: 'function', name: tool.name, description: tool.description, parameters: tool.inputSchema,
              })),
            }
            : {}),
        }),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (error instanceof ConnectorError) throw error;
      throw new ConnectorError('network', engineMessages('couldNotConnectToTheServer'));
    }
    if (response.ok) return response;
    if (agent) {
      const body = await response.text().catch(() => '');
      if (AGENT_USAGE_LIMIT.test(body.slice(0, 4_096))) {
        throw new ConnectorError('rate_limit', engineMessages('usageLimitReachedHttp', { status: 429 }), 429, errorFromResponse(response).resetAt);
      }
      throw errorFromFailedBody(response, body);
    }
    if (response.status !== 400) throw await errorFromFailedResponse(response);
    const body = await response.text().catch(() => '');
    const error = errorFromFailedBody(response, body);
    // 본문은 오류 표시만 찾고 메시지에 옮기지 않는다.
    if (MODEL_UNAVAILABLE.test(body.slice(0, 4_096))) throw new ModelUnavailable(error);
    throw error;
  }

  return {
    id: 'chatgpt',
    async *stream(req: ChatRequest, signal?: AbortSignal): AsyncIterable<ChatEvent> {
      const { accessToken, accountId, clientId } = await options.tokens.get();
      const agent = chatgptAgentClientId({ clientId }) !== undefined;
      const key = `${accountId ?? ''}\u0000${req.model}`;
      const remembered = substitutes.get(key);
      if (remembered && Date.now() - remembered.at >= SUBSTITUTE_TTL_MS) substitutes.delete(key);
      const model = agent ? req.model : substitutes.get(key)?.model ?? req.model;
      let response: Response;
      try {
        response = await open(model, req, accessToken, accountId, agent, signal);
      } catch (error) {
        // 이 계정 요금제에 없는 모델이라는 400 일 때만 목록을 읽고, 목록에 없으면 목록 기본 모델로 한 번 더 보낸다.
        // 에이전트 토큰은 /codex/models 를 쓰지 않아 이 대체를 하지 않는다.
        if (!(error instanceof ModelUnavailable)) throw error;
        const picked = await catalogModel(accessToken, accountId, model, signal);
        // 목록을 읽는 중에 취소됐으면 원래 400 이 아니라 취소로 끝낸다.
        if (signal?.aborted) throw new ConnectorError('aborted', error.original.message);
        if (picked === undefined || picked === model) throw error.original;
        try {
          response = await open(picked, req, accessToken, accountId, agent, signal);
        } catch (retry) {
          throw retry instanceof ModelUnavailable ? retry.original : retry;
        }
        // 바꾼 모델로 응답이 열렸을 때만 기억한다.
        substitutes.set(key, { model: picked, at: Date.now() });
      }
      if (!response.body) throw new ConnectorError('unknown', engineMessages('emptyResponseBody'));

      for await (const event of parseSse(response.body)) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(event.data);
        } catch {
          continue;
        }
        if (!isRecord(parsed)) continue;
        if (parsed.type === 'response.output_text.delta' && typeof parsed.delta === 'string') {
          yield { type: 'text', delta: parsed.delta };
        } else if (parsed.type === 'response.output_item.done') {
          const call = readFunctionCall(parsed.item);
          if (call) yield call;
        } else if (parsed.type === 'response.completed') {
          const usage = readUsage(parsed.response);
          yield usage ? { type: 'done', usage } : { type: 'done' };
          return;
        } else if (parsed.type === 'response.failed' || parsed.type === 'error') {
          throw new ConnectorError('unknown', engineMessages('chatgptCouldNotFinishItsResponse'));
        }
      }
      throw new ConnectorError('network', engineMessages('theConnectionClosedBeforeChatgptFinishedResponding'));
    },
  };
}

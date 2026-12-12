import { engineMessages } from '../locale/messages/engineMessages.ts';
import type { Locale } from '../locale/settings.ts';
import type { CostClass, ToolEffect } from '@brnd-corp/altr-plugin-api';
import type { ProviderId } from '@brnd-corp/altr-pack';

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  rawArguments?: string;
}

export type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string; isError?: boolean };

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export type ToolSpec = ToolDef & { pluginId: string; cost: CostClass; effect: ToolEffect };

export interface ToolResult {
  toolCallId: string;
  name: string;
  content: string;
  isError: boolean;
  status: 'ok' | 'error' | 'denied' | 'skipped';
}

export interface ChatRequest {
  /** Language of connector-generated transcript labels. */
  locale?: Locale;
  purpose?: 'compaction';
  model: string;
  system: string;
  messages: ChatMessage[];
  /** 선택 필드. 없으면 요청 본문에 tools 를 싣지 않는다. */
  tools?: ToolDef[];
  /** 선택 필드. 이 요청만의 생각 강도. reasoning_effort 를 받는 연결부가 연결부 기본값보다 먼저 쓴다. */
  reasoningEffort?: 'low' | 'medium' | 'high';
}

export interface Usage {
  input?: number;
  output?: number;
}

export type ChatEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'done'; usage?: Usage };

export type ErrorKind = 'auth' | 'rate_limit' | 'refused' | 'network' | 'aborted' | 'unknown';

export class ConnectorError extends Error {
  readonly kind: ErrorKind;
  readonly status?: number;
  readonly resetAt?: number;

  constructor(kind: ErrorKind, message: string, status?: number, resetAt?: number) {
    super(message);
    this.name = 'ConnectorError';
    this.kind = kind;
    if (status !== undefined) this.status = status;
    if (resetAt !== undefined) this.resetAt = resetAt;
  }
}

export interface Connector {
  id: ProviderId;
  stream(req: ChatRequest, signal?: AbortSignal): AsyncIterable<ChatEvent>;
}

export interface FetchInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export type FetchLike = (url: string, init: FetchInit) => Promise<Response>;

export interface AccessToken {
  accessToken: string;
  accountId?: string;
  /** 에이전트 로그인 토큰이면 발급된 client id. */
  clientId?: string;
}

export interface TokenSource {
  get(): Promise<AccessToken>;
}

/**
 * HTTP 상태를 오류 종류로 옮긴다. 서버가 보낸 본문은 토큰이 섞여 있을 수 있어 메시지에 넣지 않는다.
 */
export function errorFromStatus(status: number): ConnectorError {
  if (status === 401 || status === 403) return new ConnectorError('auth', engineMessages('authenticationDeniedHttp', { status }), status);
  if (status === 429) return new ConnectorError('rate_limit', engineMessages('usageLimitReachedHttp', { status }), status);
  return new ConnectorError('unknown', engineMessages('requestFailedHttp', { status }), status);
}

function resetAtFromHeader(response: Response): number | undefined {
  const absolute = response.headers.get('x-codex-primary-reset-at');
  if (absolute !== null) {
    const value = Number(absolute);
    if (Number.isFinite(value)) return value < 1_000_000_000_000 ? value * 1_000 : value;
  }
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter === null) return undefined;
  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds)) return Date.now() + seconds * 1_000;
  const date = Date.parse(retryAfter);
  return Number.isNaN(date) ? undefined : date;
}

export function errorFromResponse(response: Response): ConnectorError {
  const error = errorFromStatus(response.status);
  const resetAt = resetAtFromHeader(response);
  return resetAt === undefined ? error : new ConnectorError(error.kind, error.message, error.status, resetAt);
}

/** 크레딧·결제 한도를 뜻하는 오류 코드. xAI 는 크레딧이 없으면 403 + personal-team-blocked:spending-limit 을 준다. */
const CREDITS_CODE = /spending.?limit|insufficient.?(quota|credits?|balance)|out.?of.?credits|billing/i;

/** 본문 JSON 에서 오류 코드 문자열만 꺼낸다. 메시지 문장은 토큰이 섞일 수 있어 읽지 않는다. */
function errorCodeOf(body: string): string | undefined {
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { return undefined; }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const top = parsed as { code?: unknown; error?: unknown };
  if (typeof top.code === 'string') return top.code;
  if (typeof top.error === 'object' && top.error !== null) {
    const inner = top.error as { code?: unknown; type?: unknown };
    if (typeof inner.code === 'string') return inner.code;
    if (typeof inner.type === 'string') return inner.type;
  }
  return undefined;
}

/**
 * 무효·만료된 API 키. Gemini 는 키가 틀리거나 만료되면 401 이 아니라 400 으로 답한다. 만료는 API_KEY_INVALID 를 싣지만,
 * OpenAI 호환 주소에 틀린 키를 보내면 표시 없이 "Please pass a valid API key" 만, 키가 비면
 * "Missing or invalid Authorization header" 만 온다(2026-12-08 실측). 본문에서 이 표시만 찾고, 본문 글은 메시지에 옮기지 않는다.
 */
const INVALID_KEY = /API_KEY_INVALID|API key (?:not valid|expired)|pass a valid API key|invalid Authorization header|invalid[_ ]?api[_ ]?key|incorrect api key/i;

/**
 * 이미 읽은 본문으로 실패 응답을 오류로 바꾼다. 402·403 은 크레딧 소진(구독·결제 문제)을 인증 거부와 가르고,
 * 400·403 의 무효 키 표시는 다시 연결하라는 auth 오류로 바꾼다. 본문은 앞 4KB 만 본다.
 */
export function errorFromFailedBody(response: Response, body: string): ConnectorError {
  const head = body.slice(0, 4_096);
  if (response.status === 402 || response.status === 403) {
    const code = errorCodeOf(head);
    if (response.status === 402 || (code !== undefined && CREDITS_CODE.test(code))) {
      return new ConnectorError('rate_limit', engineMessages('creditsExhaustedHttp', { status: response.status }), response.status);
    }
  }
  if ((response.status === 400 || response.status === 403) && INVALID_KEY.test(head)) {
    return new ConnectorError('auth', engineMessages('apiKeyInvalidHttp', { status: response.status }), response.status);
  }
  return errorFromResponse(response);
}

/**
 * 2xx 가 아닌 응답을 오류로 바꾼다. 400·402·403 만 본문을 읽어 크레딧 소진과 무효 키를 가린다.
 * 크레딧 소진은 다시 로그인해도 풀리지 않는다.
 */
export async function errorFromFailedResponse(response: Response): Promise<ConnectorError> {
  if (response.status === 400 || response.status === 402 || response.status === 403) {
    return errorFromFailedBody(response, await response.text().catch(() => ''));
  }
  return errorFromResponse(response);
}

/** fetch 를 부르고, 던지면 network 오류로, 2xx 가 아니면 상태에 맞는 오류로 바꾼다. */
export async function fetchOk(fetch: FetchLike, url: string, init: FetchInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (error instanceof ConnectorError) throw error;
    throw new ConnectorError('network', engineMessages('couldNotConnectToTheServer'));
  }
  if (!response.ok) throw await errorFromFailedResponse(response);
  return response;
}

export function defaultFetch(): FetchLike {
  return (url, init) => fetch(url, init);
}

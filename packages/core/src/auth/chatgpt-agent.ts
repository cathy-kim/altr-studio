import { engineMessages } from '../locale/messages/engineMessages.ts';
import { ConnectorError, type FetchLike } from '../connectors/types.ts';
import { chatgptRefresh } from './chatgpt.ts';
import { postForm, tokenFromResponse } from './oauth.ts';
import type { StoredToken } from './token-source.ts';

/**
 * OpenAI 공식 "Sign in with ChatGPT for agents" 값. 로그인마다 dynamic_agent_client 로 등록하고
 * 콜백이 발급한 client_id 로 토큰을 교환·갱신한다. 토큰은 일반 Responses API 에 Bearer 로 보낸다.
 */
export const CHATGPT_AGENT = {
  dynamicClientId: 'dynamic_agent_client',
  authorizeUrl: 'https://auth.openai.com/api/accounts/authorize',
  tokenUrl: 'https://auth.openai.com/api/accounts/oauth/token',
  resource: 'https://api.openai.com/v1',
  redirectUri: 'http://127.0.0.1:1455/auth/callback',
  directScope: 'chatgpt.tokens.use.direct',
  scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
  responsesUrl: 'https://api.openai.com/v1/responses',
  agentName: 'ALTR Story',
} as const;

/** 실제 만료보다 이만큼 앞당겨 만료로 친다. */
const EXPIRY_MARGIN_MS = 3 * 60_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 에이전트 토큰의 client id. trim 해서 비면 없는 것(예전 토큰)으로 본다. 저장·읽기·커넥터·갱신이 모두 이 판정을 쓴다. */
export function chatgptAgentClientId(token: { clientId?: string | undefined }): string | undefined {
  const clientId = token.clientId?.trim();
  return clientId ? clientId : undefined;
}

export function isChatgptAgentHostUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function chatgptAgentAuthorizeUrl(params: {
  hostUuid: string; challenge: string; state: string; nonce: string; agentName?: string;
}): string {
  if (!isChatgptAgentHostUuid(params.hostUuid)) throw new Error('agent host id must be a UUID');
  const query = new URLSearchParams({
    client_id: CHATGPT_AGENT.dynamicClientId,
    agent_name_hint: params.agentName ?? CHATGPT_AGENT.agentName,
    ext_agent_host_id: `urn:uuid:${params.hostUuid.toLowerCase()}`,
    response_type: 'code',
    redirect_uri: CHATGPT_AGENT.redirectUri,
    resource: CHATGPT_AGENT.resource,
    scope: CHATGPT_AGENT.scope,
    state: params.state,
    code_challenge: params.challenge,
    code_challenge_method: 'S256',
    nonce: params.nonce,
  });
  return `${CHATGPT_AGENT.authorizeUrl}?${query.toString()}`;
}

/** 콜백 주소에서 code 와 발급된 client_id 를 꺼낸다. state 가 다르거나 값이 빠지면 거절한다. */
export function parseChatgptAgentCallback(url: URL, expectedState: string): { code: string; clientId: string } {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const clientId = url.searchParams.get('client_id')?.trim();
  if (!code || state !== expectedState || !clientId) {
    throw new ConnectorError('auth', engineMessages('chatgptAgentSignInResponseInvalid'));
  }
  return { code, clientId };
}

function agentToken(json: Record<string, unknown>, clientId: string, now: () => number, previous?: StoredToken): StoredToken {
  // 참고 구현과 같이 만료 시간은 0보다 큰 유한한 수여야 하고, 코드 교환(previous 없음)은 refresh_token 이 있어야 한다.
  const expiresIn = json.expires_in;
  const refreshToken = json.refresh_token;
  if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0
    || (previous === undefined && (typeof refreshToken !== 'string' || refreshToken.trim() === ''))) {
    throw new ConnectorError('auth', engineMessages('chatgptAgentSignInResponseInvalid'));
  }
  const scopes = typeof json.scope === 'string' ? json.scope.trim().split(/\s+/) : [];
  if (!scopes.includes(CHATGPT_AGENT.directScope)) {
    throw new ConnectorError('auth', engineMessages('chatgptAgentGrantMissingApiAccess'));
  }
  const token = tokenFromResponse(json, now, previous);
  return { ...token, expiresAt: now() + expiresIn * 1000 - EXPIRY_MARGIN_MS, clientId };
}

export async function chatgptAgentExchangeCode(
  fetch: FetchLike,
  params: { code: string; verifier: string; clientId: string },
  now: () => number,
): Promise<StoredToken> {
  const result = await postForm(fetch, CHATGPT_AGENT.tokenUrl, {
    grant_type: 'authorization_code',
    client_id: params.clientId,
    code: params.code,
    code_verifier: params.verifier,
    redirect_uri: CHATGPT_AGENT.redirectUri,
    resource: CHATGPT_AGENT.resource,
  });
  if (!result.ok) throw new ConnectorError('auth', engineMessages('chatgptSignInWasDeniedHttp', { status: result.status }), result.status);
  // id_token 은 쓰지 않지만 응답 계약의 일부라 있는지만 본다.
  const idToken = result.json.id_token;
  if (typeof idToken !== 'string' || idToken.trim() === '') {
    throw new ConnectorError('auth', engineMessages('chatgptAgentSignInResponseInvalid'));
  }
  return agentToken(result.json, params.clientId, now);
}

export async function chatgptAgentRefresh(fetch: FetchLike, token: StoredToken, now: () => number): Promise<StoredToken> {
  const clientId = chatgptAgentClientId(token);
  if (!clientId || !token.refreshToken) throw new ConnectorError('auth', engineMessages('yourChatgptConnectionExpired'));
  const result = await postForm(fetch, CHATGPT_AGENT.tokenUrl, {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: token.refreshToken,
    resource: CHATGPT_AGENT.resource,
  });
  if (!result.ok) throw new ConnectorError('auth', engineMessages('couldNotRefreshYourChatgptConnectionHttp', { status: result.status }), result.status);
  return agentToken(result.json, clientId, now, token);
}

/** 저장 토큰에 clientId 가 있으면 에이전트 갱신, 없으면 예전(Codex client id) 갱신. */
export function refreshChatgptToken(fetch: FetchLike, token: StoredToken, now: () => number): Promise<StoredToken> {
  return chatgptAgentClientId(token) !== undefined ? chatgptAgentRefresh(fetch, token, now) : chatgptRefresh(fetch, token, now);
}

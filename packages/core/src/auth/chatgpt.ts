import { engineMessages } from '../locale/messages/engineMessages.ts';
import { ConnectorError, type FetchLike } from '../connectors/types.ts';
import { base64UrlDecodeText, isRecord, postForm, tokenFromResponse } from './oauth.ts';
import type { StoredToken } from './token-source.ts';

/**
 * ChatGPT 구독 로그인 값. 공식 제3자용 API 가 아니라 Codex CLI 의 공개 client id 를 쓰는 경로라
 * 제공자가 바꾸면 끊길 수 있다.
 */
export const CHATGPT = {
  clientId: 'app_EMoamEEZ73f0CkXaXp7hrann',
  authorizeUrl: 'https://auth.openai.com/oauth/authorize',
  tokenUrl: 'https://auth.openai.com/oauth/token',
  redirectUri: 'http://localhost:1455/auth/callback',
  scope: 'openid profile email offline_access',
  baseUrl: 'https://chatgpt.com/backend-api/codex',
  /** 모델 목록(/models)은 이 값이 없으면 400 이고, 모델마다 최소 클라이언트 버전이 있어 낮으면 목록이 빈다. */
  clientVersion: '0.200.0',
} as const;

const AUTH_CLAIM = 'https://api.openai.com/auth';

export function chatgptAuthorizeUrl(params: { challenge: string; state: string }): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: CHATGPT.clientId,
    redirect_uri: CHATGPT.redirectUri,
    scope: CHATGPT.scope,
    code_challenge: params.challenge,
    code_challenge_method: 'S256',
    state: params.state,
    id_token_add_organizations: 'true',
    codex_cli_simplified_flow: 'true',
    originator: 'codex_cli_rs',
  });
  return `${CHATGPT.authorizeUrl}?${query.toString()}`;
}

export function accountIdFromJwt(jwt: string): string | undefined {
  const payload = jwt.split('.')[1];
  if (!payload) return undefined;
  try {
    const claims: unknown = JSON.parse(base64UrlDecodeText(payload));
    const auth = isRecord(claims) ? claims[AUTH_CLAIM] : undefined;
    const id = isRecord(auth) ? auth.chatgpt_account_id : undefined;
    return typeof id === 'string' ? id : undefined;
  } catch {
    return undefined;
  }
}

/** 토큰 JWT 에서 계정 이메일을 꺼낸다. OpenAI 토큰은 email 을 profile 클레임에 둔다. 못 읽으면 undefined. */
export function emailFromJwt(jwt: string): string | undefined {
  const payload = jwt.split('.')[1];
  if (!payload) return undefined;
  try {
    const claims: unknown = JSON.parse(base64UrlDecodeText(payload));
    if (!isRecord(claims)) return undefined;
    const profile = claims['https://api.openai.com/profile'];
    const email = isRecord(profile) && typeof profile.email === 'string' ? profile.email : claims.email;
    return typeof email === 'string' && email.includes('@') ? email : undefined;
  } catch {
    return undefined;
  }
}

function withAccountId(token: StoredToken, json: Record<string, unknown>): StoredToken {
  const fromId = typeof json.id_token === 'string' ? accountIdFromJwt(json.id_token) : undefined;
  const accountId = fromId ?? accountIdFromJwt(token.accessToken) ?? token.accountId;
  return accountId !== undefined ? { ...token, accountId } : token;
}

export async function chatgptExchangeCode(
  fetch: FetchLike,
  params: { code: string; verifier: string; redirectUri?: string },
  now: () => number,
): Promise<StoredToken> {
  const result = await postForm(fetch, CHATGPT.tokenUrl, {
    grant_type: 'authorization_code',
    client_id: CHATGPT.clientId,
    code: params.code,
    code_verifier: params.verifier,
    redirect_uri: params.redirectUri ?? CHATGPT.redirectUri,
  });
  if (!result.ok) throw new ConnectorError('auth', engineMessages('chatgptSignInWasDeniedHttp', { status: result.status }), result.status);
  return withAccountId(tokenFromResponse(result.json, now), result.json);
}

export async function chatgptRefresh(fetch: FetchLike, token: StoredToken, now: () => number): Promise<StoredToken> {
  if (!token.refreshToken) throw new ConnectorError('auth', engineMessages('yourChatgptConnectionExpired'));
  const result = await postForm(fetch, CHATGPT.tokenUrl, {
    grant_type: 'refresh_token',
    client_id: CHATGPT.clientId,
    refresh_token: token.refreshToken,
    scope: CHATGPT.scope,
  });
  if (!result.ok) throw new ConnectorError('auth', engineMessages('couldNotRefreshYourChatgptConnectionHttp', { status: result.status }), result.status);
  return withAccountId(tokenFromResponse(result.json, now, token), result.json);
}

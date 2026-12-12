import { engineMessages } from '../locale/messages/engineMessages.ts';
import { ConnectorError, type FetchLike } from '../connectors/types.ts';
import type { StoredToken } from './token-source.ts';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface FormResult {
  ok: boolean;
  status: number;
  json: Record<string, unknown>;
}

/** x-www-form-urlencoded POST. 응답 상태와 JSON 본문을 그대로 돌려준다. */
export async function postForm(fetch: FetchLike, url: string, params: Record<string, string>): Promise<FormResult> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(params).toString(),
    });
  } catch {
    throw new ConnectorError('network', engineMessages('couldNotReachTheSignInServer'));
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    json = {};
  }
  return { ok: response.ok, status: response.status, json: isRecord(json) ? json : {} };
}

/** OAuth 토큰 응답을 저장 형식으로 옮긴다. 응답에 없는 값은 이전 토큰에서 이어받는다. */
export function tokenFromResponse(json: Record<string, unknown>, now: () => number, previous?: StoredToken): StoredToken {
  const accessToken = json.access_token;
  if (typeof accessToken !== 'string' || accessToken === '') {
    throw new ConnectorError('auth', engineMessages('theSignInResponseHasNoAccessToken'));
  }
  const refreshToken = typeof json.refresh_token === 'string' ? json.refresh_token : previous?.refreshToken;
  const expiresAt = typeof json.expires_in === 'number' ? now() + json.expires_in * 1000 : undefined;
  return {
    accessToken,
    ...(refreshToken !== undefined ? { refreshToken } : {}),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    ...(previous?.accountId !== undefined ? { accountId: previous.accountId } : {}),
  };
}

// base64url 정본은 @brnd-corp/altr-pack(서명 검증과 같은 인코딩).
export { base64UrlEncode } from '@brnd-corp/altr-pack';

export function base64UrlDecodeText(text: string): string {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  const binary = atob(padded);
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

import { engineMessages } from '../locale/messages/engineMessages.ts';
import { ConnectorError, type FetchLike } from '../connectors/types.ts';
import { isRecord, tokenFromResponse } from './oauth.ts';
import { CHATGPT, chatgptExchangeCode } from './chatgpt.ts';
import type { StoredToken } from './token-source.ts';

export const CHATGPT_DEVICE = {
  userCodeUrl: 'https://auth.openai.com/api/accounts/deviceauth/usercode',
  tokenUrl: 'https://auth.openai.com/api/accounts/deviceauth/token',
  verificationUrl: 'https://auth.openai.com/codex/device',
  redirectUri: 'https://auth.openai.com/deviceauth/callback',
} as const;

export interface ChatgptDeviceStart {
  deviceAuthId: string;
  userCode: string;
  verificationUri: string;
  intervalMs: number;
  expiresAt: number;
}

function numberField(value: unknown, fallback: number): number {
  const result = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(result) && result > 0 ? result : fallback;
}

async function responseJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await response.json();
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

async function deviceRequest(fetch: FetchLike, url: string, body: Record<string, string>): Promise<{ response: Response; json: Record<string, unknown> }> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ConnectorError('network', engineMessages('couldNotReachTheChatgptSignInServer'));
  }
  return { response, json: await responseJson(response) };
}

export async function startChatgptDevice(fetch: FetchLike, now: () => number): Promise<ChatgptDeviceStart> {
  const { response, json } = await deviceRequest(fetch, CHATGPT_DEVICE.userCodeUrl, { client_id: CHATGPT.clientId });
  const deviceAuthId = json.device_auth_id;
  const userCode = json.user_code ?? json.usercode;
  if (!response.ok || typeof deviceAuthId !== 'string' || typeof userCode !== 'string') {
    throw new ConnectorError('auth', engineMessages('couldNotStartChatgptDeviceSignInHttp', { status: response.status }), response.status);
  }
  const intervalS = numberField(json.interval, 5);
  const expiresS = numberField(json.expires_in, 900);
  const verification = typeof json.verification_url === 'string' ? json.verification_url : CHATGPT_DEVICE.verificationUrl;
  return {
    deviceAuthId,
    userCode,
    verificationUri: verification,
    intervalMs: intervalS * 1_000,
    expiresAt: now() + expiresS * 1_000,
  };
}

export async function pollChatgptDevice(
  fetch: FetchLike,
  start: ChatgptDeviceStart,
  deps: { now: () => number; sleep: (ms: number) => Promise<void> },
): Promise<StoredToken> {
  let intervalMs = start.intervalMs;
  let delayMs = 0;
  const expired = () => new ConnectorError('auth', engineMessages('yourChatgptSignInCodeExpiredTryAgain'));
  for (;;) {
    const remaining = start.expiresAt - deps.now();
    if (remaining <= 0) throw expired();
    if (delayMs > 0) await deps.sleep(Math.min(delayMs, remaining));
    if (deps.now() >= start.expiresAt) throw expired();
    const { response, json } = await deviceRequest(fetch, CHATGPT_DEVICE.tokenUrl, {
      device_auth_id: start.deviceAuthId,
      user_code: start.userCode,
    });
    if (response.ok) {
      if (typeof json.access_token === 'string') return tokenFromResponse(json, deps.now);
      const authorizationCode = json.authorization_code;
      const verifier = json.code_verifier;
      if (typeof authorizationCode !== 'string' || typeof verifier !== 'string') {
        throw new ConnectorError('auth', engineMessages('invalidChatgptDeviceSignInResponse'), response.status);
      }
      return chatgptExchangeCode(fetch, { code: authorizationCode, verifier, redirectUri: CHATGPT_DEVICE.redirectUri }, deps.now);
    }
    const rawCode = isRecord(json.error) ? json.error.code : json.error;
    const code = typeof rawCode === 'string' ? rawCode.replace(/^deviceauth_/, '') : undefined;
    switch (code) {
      case 'authorization_pending': break;
      case 'slow_down': intervalMs += 5000; break;
      case 'expired_token': throw expired();
      case 'access_denied': throw new ConnectorError('auth', engineMessages('chatgptSignInWasDenied'), response.status);
      case 'not_found': throw new ConnectorError('auth', engineMessages('chatgptSignInCodeNotFoundTryAgain'), response.status);
      default:
        if (response.status !== 403 && response.status !== 404) {
          throw new ConnectorError('auth', engineMessages('chatgptDeviceSignInDidNotFinishHttp', { status: response.status }), response.status);
        }
    }
    delayMs = intervalMs;
  }
}

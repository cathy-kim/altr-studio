import { engineMessages } from '../locale/messages/engineMessages.ts';
import { ConnectorError, type FetchLike } from '../connectors/types.ts';
import { isRecord, postForm, tokenFromResponse } from './oauth.ts';
import type { StoredToken } from './token-source.ts';

/**
 * Grok 구독 로그인 값. 공식 제3자용 API 가 아니라 Grok CLI 용 공개 client id 를 쓰는 경로라
 * 제공자가 바꾸면 끊길 수 있다.
 */
export const GROK = {
  issuer: 'https://auth.x.ai',
  discoveryUrl: 'https://auth.x.ai/.well-known/openid-configuration',
  deviceCodeUrl: 'https://auth.x.ai/oauth2/device/code',
  clientId: 'b1a00492-073a-47ea-816f-4c329264a828',
  scope: 'openid profile email offline_access grok-cli:access api:access',
  baseUrl: 'https://api.x.ai/v1',
} as const;

export interface DeviceStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete?: string;
  intervalMs: number;
  /** epoch ms */
  expiresAt: number;
}

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const DEFAULT_INTERVAL_S = 5;
const DEFAULT_EXPIRES_S = 600;
const SLOW_DOWN_MS = 5000;

/** RFC 8628 기기 코드 로그인을 시작한다. */
export async function startDeviceFlow(
  fetch: FetchLike,
  cfg: { deviceCodeUrl: string; clientId: string; scope: string },
  now: () => number,
): Promise<DeviceStart> {
  const result = await postForm(fetch, cfg.deviceCodeUrl, { client_id: cfg.clientId, scope: cfg.scope });
  const { device_code: deviceCode, user_code: userCode, verification_uri: verificationUri } = result.json;
  if (!result.ok || typeof deviceCode !== 'string' || typeof userCode !== 'string' || typeof verificationUri !== 'string') {
    throw new ConnectorError('auth', engineMessages('couldNotStartSignInHttp', { status: result.status }), result.status);
  }
  const complete = result.json.verification_uri_complete;
  const interval = typeof result.json.interval === 'number' ? result.json.interval : DEFAULT_INTERVAL_S;
  const expiresIn = typeof result.json.expires_in === 'number' ? result.json.expires_in : DEFAULT_EXPIRES_S;
  return {
    deviceCode,
    userCode,
    verificationUri,
    ...(typeof complete === 'string' ? { verificationUriComplete: complete } : {}),
    intervalMs: interval * 1000,
    expiresAt: now() + expiresIn * 1000,
  };
}

/** 사용자가 브라우저에서 승인할 때까지 토큰 주소를 주기적으로 확인한다. */
export async function pollDeviceToken(
  fetch: FetchLike,
  cfg: { tokenUrl: string; clientId: string },
  start: DeviceStart,
  deps: { now: () => number; sleep: (ms: number) => Promise<void> },
): Promise<StoredToken> {
  let intervalMs = start.intervalMs;
  for (;;) {
    await deps.sleep(intervalMs);
    if (deps.now() >= start.expiresAt) throw new ConnectorError('auth', engineMessages('yourSignInCodeExpiredTryAgain'));
    const result = await postForm(fetch, cfg.tokenUrl, {
      grant_type: DEVICE_GRANT,
      device_code: start.deviceCode,
      client_id: cfg.clientId,
    });
    if (result.ok) return tokenFromResponse(result.json, deps.now);
    const error = result.json.error;
    if (error === 'authorization_pending') continue;
    if (error === 'slow_down') {
      intervalMs += SLOW_DOWN_MS;
      continue;
    }
    throw new ConnectorError('auth', engineMessages('signInDidNotFinish', { value1: typeof error === 'string' ? error : `HTTP ${result.status}` }), result.status);
  }
}

/** discovery 문서에서 토큰 주소를 읽는다. 발급자와 다른 호스트면 거부한다. */
export async function grokTokenUrl(fetch: FetchLike): Promise<string> {
  let json: unknown;
  try {
    const response = await fetch(GROK.discoveryUrl, { method: 'GET', headers: { Accept: 'application/json' } });
    json = await response.json();
  } catch {
    throw new ConnectorError('network', engineMessages('couldNotReachTheGrokSignInServer'));
  }
  const endpoint = isRecord(json) ? json.token_endpoint : undefined;
  if (typeof endpoint !== 'string' || new URL(endpoint).origin !== new URL(GROK.issuer).origin) {
    throw new ConnectorError('auth', engineMessages('invalidGrokSignInServerMetadata'));
  }
  return endpoint;
}

export async function grokRefresh(fetch: FetchLike, tokenUrl: string, token: StoredToken, now: () => number): Promise<StoredToken> {
  if (!token.refreshToken) throw new ConnectorError('auth', engineMessages('yourGrokConnectionExpired'));
  const result = await postForm(fetch, tokenUrl, {
    grant_type: 'refresh_token',
    client_id: GROK.clientId,
    refresh_token: token.refreshToken,
  });
  if (!result.ok) throw new ConnectorError('auth', engineMessages('couldNotRefreshYourGrokConnectionHttp', { status: result.status }), result.status);
  return tokenFromResponse(result.json, now, token);
}

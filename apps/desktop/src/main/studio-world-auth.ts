/**
 * ALTR World 로그인(공개 MCP OAuth). World 주소는 설정 값으로만 받는다(코드에 박지 않는다).
 * 순서: 무인증 POST /mcp 의 401 challenge → discovery → 동적 등록(client secret 없음) → PKCE S256 → 시스템 브라우저 동의 →
 * 127.0.0.1 루프백으로 코드 받기 → 토큰 교환(scope 'mcp studio').
 *
 * 토큰은 메인 프로세스에만 있다: <home>/world-auth.bin 에 safeStorage 로 암호화해 두고, 못 쓰면 파일 없이 이 세션 동안만
 * 메모리에 둔다(평문 파일 금지). 렌더러·로그·오류 문구에 토큰을 싣지 않는다.
 *
 * 공개판에 들어가는 파일이다: World 창·계정 연결(main/world-*)·Story 엔진을 가져오지 않는다(studio-world-boundary.test.ts).
 */
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  base64UrlEncode, createPkce, discoverMcpAuth, mcpAuthorizeUrl, mcpExchangeCode, registerClient,
  type FetchInit, type FetchLike, type UrlPolicy,
} from '@opencharacter/core/studio';
import type { WorldError } from '@brnd-corp/altr-world-format';
import type { SafeStorageProvider } from './auth-store.ts';

export const WORLD_AUTH_FILE = 'world-auth.bin';
/** 초안·시험 플레이(studio_*)와 올리기(create_world·submit_world)를 함께 쓰는 범위. */
export const WORLD_SCOPE = 'mcp studio';
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
/** 만료까지 이만큼 남으면 미리 갱신한다. */
const EARLY_REFRESH_MS = 120_000;

/** 화면이 문구를 고르는 코드. 메인은 문구를 만들지 않는다. */
export type WorldErrorCode =
  | 'not_configured' | 'login_required' | 'invite_required' | 'creator_required' | 'rate_limited'
  | 'sign_in_canceled' | 'sign_in_timeout' | 'invalid_world' | 'tier_required' | 'unconfirmed' | 'conflict'
  | 'not_found' | 'busy' | 'unavailable';

/** World 연결 실패. 문구는 코드 꼬리 ' [world_<code>]' 뿐이라 토큰·서버 응답 원문이 실리지 않는다. */
export class WorldAuthError extends Error {
  constructor(readonly code: WorldErrorCode) {
    super(`[world_${code}]`);
    this.name = 'WorldAuthError';
  }
}

/** 렌더러로 가는 결과. 성공이면 ok 와 그 명령의 값, 실패면 코드와(검사 오류면) 칸별 오류뿐이다. */
export type WorldFailure = { readonly ok: false; readonly code: WorldErrorCode; readonly errors?: readonly WorldError[] };
export type WorldResult = { readonly ok: true } | WorldFailure;

/** World MCP 도구 한 번 부르기. data 는 도구의 structuredContent, isError 는 도구 실패(HTTP 오류는 WorldAuthError 로 던진다). */
export type WorldCall = (name: string, args: Record<string, unknown>) => Promise<{ data: Record<string, unknown>; isError: boolean }>;

const TOOL_CODES: readonly WorldErrorCode[] = ['creator_required', 'rate_limited', 'conflict', 'not_found', 'invite_required'];
/** 도구 실패 결과를 코드로 바꾼다. 모르는 오류는 unavailable(서버 문구는 싣지 않는다). */
export function toolFailure(data: Record<string, unknown>): WorldFailure {
  if (data.error === 'invalid_world') return { ok: false, code: 'invalid_world', errors: Array.isArray(data.errors) ? data.errors.filter(isWorldError) : [] };
  const code = TOOL_CODES.find(known => known === data.error);
  return { ok: false, code: code ?? 'unavailable' };
}
function isWorldError(value: unknown): value is WorldError {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.path === 'string' && typeof v.code === 'string' && typeof v.message === 'string';
}

/** https 주소, 또는 이 기기의 http 주소(localhost 는 127.0.0.1 로 바꾼다)만 받는다. 경로는 버린다. 아니면 null. */
export function worldPublishOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.username || url.password) return null;
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol !== 'http:' || !loopback) return null;
  url.hostname = '127.0.0.1';
  return url.origin;
}

export interface WorldNetwork { readonly fetch: FetchLike; readonly policy: UrlPolicy }

const sameOrigin = (origin: string) => (raw: string) => {
  try { return new URL(raw).origin === origin; } catch { return false; }
};

/**
 * World 주소로만 나가는 연결. https 는 공개 주소만 허용하는 고정(pinned) 연결을 쓰고, 이 기기(127.0.0.1)의 http 는
 * 그 주소로만 보낸다. 어느 쪽이든 설정한 출처 밖으로는 보내지 않는다.
 */
export function worldNetwork(origin: string, pinned: () => WorldNetwork, loopbackFetch: FetchLike = (url, init) => fetch(url, init)): WorldNetwork {
  const allowed = sameOrigin(origin);
  if (new URL(origin).protocol === 'http:') return { fetch: loopbackFetch, policy: { allow: allowed } };
  const network = pinned();
  return { fetch: network.fetch, policy: { allow: async url => allowed(url) && await network.policy.allow(url) } };
}

interface WorldToken {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  clientId: string;
  tokenEndpoint: string;
  /** RFC 7009 해지 주소(서버가 알렸을 때만). */
  revocationEndpoint?: string;
  resource: string;
}

function isToken(value: unknown): value is WorldToken {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.accessToken === 'string' && typeof v.clientId === 'string' && typeof v.tokenEndpoint === 'string' && typeof v.resource === 'string'
    && (v.refreshToken === undefined || typeof v.refreshToken === 'string') && (v.expiresAt === undefined || typeof v.expiresAt === 'number')
    && (v.revocationEndpoint === undefined || typeof v.revocationEndpoint === 'string');
}

/** world-auth.bin. 암호화를 못 쓰면 파일을 만들지 않고 메모리에만 둔다. */
function tokenFile(home: string, storage: SafeStorageProvider) {
  const path = join(home, WORLD_AUTH_FILE);
  let memory: WorldToken | null = null;
  return {
    async read(): Promise<WorldToken | null> {
      if (!storage.isEncryptionAvailable()) return memory;
      try {
        const data: unknown = JSON.parse(storage.decryptString(await readFile(path)));
        return isToken(data) ? data : null;
      } catch {
        return null;
      }
    },
    async write(token: WorldToken): Promise<void> {
      if (!storage.isEncryptionAvailable()) { memory = token; return; }
      await writeFile(path, storage.encryptString(JSON.stringify(token)), { mode: 0o600 });
      await chmod(path, 0o600).catch(() => undefined);
    },
    async remove(): Promise<void> {
      memory = null;
      await rm(path, { force: true });
    },
  };
}

export interface WorldAuthOptions {
  /** worldPublishOrigin 을 거친 출처. */
  readonly origin: string;
  readonly home: string;
  readonly storage: SafeStorageProvider;
  readonly network: WorldNetwork;
  /** 시스템 브라우저로 연다(shell.openExternal). */
  readonly openUrl: (url: string) => Promise<void> | void;
  readonly now?: () => number;
  readonly timeoutMs?: number;
}

const jsonInit = (body: unknown): FetchInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) });

export function createWorldAuth(o: WorldAuthOptions) {
  const now = o.now ?? Date.now;
  const resource = o.origin + '/mcp';
  const file = tokenFile(o.home, o.storage);
  let refreshing: Promise<string> | undefined;
  let cancel: ((error: WorldAuthError) => void) | undefined;

  // 실패는 그 호출의 오류로만 던진다(남겨 두는 실패 상태가 없다: 다른 요청의 결과로 잘못 읽히지 않게).
  const fail = (code: WorldErrorCode): never => { throw new WorldAuthError(code); };
  const fresh = (token: WorldToken) => token.expiresAt === undefined || token.expiresAt > now() + EARLY_REFRESH_MS;

  async function current(): Promise<WorldToken> {
    const token = await file.read();
    if (!token || token.resource !== resource) return fail('login_required');
    return token;
  }

  async function refresh(token: WorldToken): Promise<string> {
    if (!token.refreshToken) {
      await file.remove();
      return fail('login_required');
    }
    if (!sameOrigin(o.origin)(token.tokenEndpoint)) return fail('login_required');
    let response: Response;
    try {
      response = await o.network.fetch(token.tokenEndpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.refreshToken, client_id: token.clientId, resource }).toString(),
      });
    } catch {
      return fail('unavailable');
    }
    const json = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (response.status === 429) return fail('rate_limited');
    if (response.ok && typeof json.access_token === 'string' && json.access_token) {
      const next: WorldToken = { ...token, accessToken: json.access_token,
        ...(typeof json.refresh_token === 'string' && { refreshToken: json.refresh_token }),
        ...(typeof json.expires_in === 'number' ? { expiresAt: now() + json.expires_in * 1000 } : { expiresAt: undefined }) };
      if (next.expiresAt === undefined) delete next.expiresAt;
      // 기다리는 사이 로그아웃했거나 다시 로그인했으면 되살리지 않는다.
      if ((await file.read())?.refreshToken !== token.refreshToken) return fail('login_required');
      await file.write(next);
      return 'Bearer ' + next.accessToken;
    }
    if (response.status === 400 || response.status === 401) {
      // 초대가 없어진 계정은 다시 로그인해도 같은 답이라 로그인을 묻지 않고 초대 안내로 끝낸다.
      await file.remove();
      return fail(json.error === 'invalid_grant' && json.error_description === 'invite_required' ? 'invite_required' : 'login_required');
    }
    return fail('unavailable');
  }

  /** 한 번에 한 갱신만 돈다(같은 refresh 토큰을 두 번 쓰면 서버가 재사용으로 보고 막는다). */
  function refreshOnce(token: WorldToken): Promise<string> {
    refreshing ??= refresh(token).finally(() => { refreshing = undefined; });
    return refreshing;
  }

  async function waitForCode(server: ReturnType<typeof createServer>, redirectUri: string, state: string, open: () => Promise<void>): Promise<string> {
    let receive!: (code: string) => void;
    let reject!: (error: WorldAuthError) => void;
    const callback = new Promise<string>((resolve, rejectWith) => { receive = resolve; reject = rejectWith; });
    cancel = reject;
    server.on('request', (request, res) => {
      const returned = new URL(request.url ?? '/', redirectUri);
      if (request.method !== 'GET' || returned.pathname !== '/callback' || returned.searchParams.get('state') !== state) {
        res.writeHead(400).end();
        return;
      }
      const code = returned.searchParams.get('code');
      const error = returned.searchParams.get('error');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        .end('<!doctype html><meta charset="utf-8"><title>ALTR Studio</title><p>ALTR Studio</p><script>window.close()</script>');
      if (code) receive(code);
      else if (error === 'invite_required') reject(new WorldAuthError('invite_required'));
      else reject(new WorldAuthError('sign_in_canceled'));
    });
    const timer = setTimeout(() => reject(new WorldAuthError('sign_in_timeout')), o.timeoutMs ?? SIGN_IN_TIMEOUT_MS);
    try {
      const [code] = await Promise.all([callback, open()]);
      return code;
    } finally {
      clearTimeout(timer);
      cancel = undefined;
    }
  }

  return {
    origin: o.origin,
    resource,
    network: o.network,
    async status(): Promise<{ signedIn: boolean }> {
      const token = await file.read();
      return { signedIn: !!token && token.resource === resource };
    },
    /** 시스템 브라우저로 World 동의 화면을 열고 루프백으로 돌아온 코드로 토큰을 받는다. */
    async signIn(): Promise<void> {
      cancel?.(new WorldAuthError('sign_in_canceled'));
      let challenge: string | null;
      try {
        const response = await o.network.fetch(resource, jsonInit({ jsonrpc: '2.0', id: 1, method: 'initialize',
          params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'ALTR Studio', version: '1' } } }));
        challenge = response.headers.get('www-authenticate');
        await response.body?.cancel();
        if (response.status === 429) return fail('rate_limited');
        if (response.status !== 401) challenge = null;
      } catch (error) {
        if (error instanceof WorldAuthError) throw error;
        return fail('unavailable');
      }
      if (!challenge) return fail('unavailable');
      const discovery = await discoverMcpAuth(o.network.fetch, challenge, o.network.policy, resource).catch(() => fail('unavailable'));
      const server = createServer();
      await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
      try {
        const address = server.address();
        if (!address || typeof address === 'string') return fail('unavailable');
        const redirectUri = `http://127.0.0.1:${address.port}/callback`;
        // 루프백 포트가 로그인마다 달라 그때마다 등록한다(공개 클라이언트, client secret 없음).
        const registration = await registerClient(o.network.fetch, discovery, { redirectUri }).catch(() => fail('unavailable'));
        if (registration.method !== 'dcr') return fail('unavailable');
        const random = (length: number) => new Uint8Array(randomBytes(length));
        const pkce = await createPkce(random);
        const state = base64UrlEncode(random(32));
        const url = mcpAuthorizeUrl(discovery, registration, { challenge: pkce.challenge, state, redirectUri, scope: WORLD_SCOPE });
        const code = await waitForCode(server, redirectUri, state, async () => { await o.openUrl(url); });
        const token = await mcpExchangeCode(o.network.fetch, discovery, registration, { code, verifier: pkce.verifier, redirectUri }, now)
          .catch(() => fail('login_required'));
        const tokenEndpoint = discovery.asMetadata.token_endpoint;
        if (typeof tokenEndpoint !== 'string') return fail('unavailable');
        const revocationEndpoint = discovery.asMetadata.revocation_endpoint;
        await file.write({ accessToken: token.accessToken, ...(token.refreshToken && { refreshToken: token.refreshToken }),
          ...(token.expiresAt !== undefined && { expiresAt: token.expiresAt }), clientId: registration.clientId, tokenEndpoint,
          ...(typeof revocationEndpoint === 'string' && sameOrigin(o.origin)(revocationEndpoint) && { revocationEndpoint }), resource });
      } catch (error) {
        if (error instanceof WorldAuthError) throw error;
        return fail('unavailable');
      } finally {
        server.close();
        server.closeAllConnections();
      }
    },
    cancelSignIn(): void {
      cancel?.(new WorldAuthError('sign_in_canceled'));
    },
    /** 서버가 해지 주소를 알렸으면 토큰을 해지(RFC 7009)하고, 성공·실패와 상관없이 이 기기의 토큰을 지운다. */
    async signOut(): Promise<void> {
      cancel?.(new WorldAuthError('sign_in_canceled'));
      const token = await file.read();
      await file.remove();
      if (!token?.revocationEndpoint || !sameOrigin(o.origin)(token.revocationEndpoint)) return;
      const body = new URLSearchParams(token.refreshToken
        ? { token: token.refreshToken, token_type_hint: 'refresh_token' } : { token: token.accessToken, token_type_hint: 'access_token' });
      body.set('client_id', token.clientId);
      try {
        const response = await o.network.fetch(token.revocationEndpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: body.toString() });
        await response.body?.cancel();
      } catch {
        // 해지를 못 해도 이 기기에서는 이미 지웠다. refresh 토큰은 서버 수명이 지나면 끝난다.
      }
    },
    /** MCP 요청에 붙일 Authorization. 만료가 가까우면 한 번 갱신한다. */
    async auth(): Promise<string> {
      const token = await current();
      return fresh(token) ? 'Bearer ' + token.accessToken : refreshOnce(token);
    },
    /** 서버가 401 로 거절한 Authorization 다음에 쓸 값. 이미 바뀌었으면 갱신 없이 지금 토큰을 준다. */
    async refreshAuth(rejected: string): Promise<string> {
      if (refreshing) return refreshing;
      const token = await current();
      if ('Bearer ' + token.accessToken !== rejected) return 'Bearer ' + token.accessToken;
      return refreshOnce(token);
    },
  };
}

export type WorldAuth = ReturnType<typeof createWorldAuth>;

/**
 * 환경 변수나 설정에서 받은 World 출처를 검증한다.
 * - 값이 없거나 빈 문자열이면 defaultOrigin 을 돌려준다.
 * - 값이 `off` 면 경고 없이 null 을 돌려준다(일부러 World 연결을 끈다).
 * - 값이 있지만 유효하지 않으면 경고를 남기고 null 을 돌려준다(World 연결 끊기).
 */
export function resolveWorldOrigin(raw: unknown, defaultOrigin: string): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return defaultOrigin;
  if (raw.trim().toLowerCase() === 'off') return null;
  const validated = worldPublishOrigin(raw);
  if (validated === null) {
    console.warn(`[studio-world] ALTR_WORLD_ORIGIN "${raw}" 이 유효하지 않아 World 연결을 끕니다.`);
    return null;
  }
  return validated;
}

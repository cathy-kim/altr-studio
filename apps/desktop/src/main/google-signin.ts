import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { SignupConsent } from '@opencharacter/core/studio';
import { desktopMessages } from './locale/messages/desktopMessages.ts';

export interface HostedTokens { accessToken: string; refreshToken: string; accountId: string; email: string }

interface Deps {
  /** 운영 마켓 오리진. 클라이언트 ID 와 토큰 교환은 이 서버가 맡는다. */
  origin: string;
  open(url: string): Promise<void>;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** 사용자가 취소하거나 화면을 닫으면 루프백 대기를 멈춘다. */
  signal?: AbortSignal;
}

/** Google 이 주인을 보증하지 않는 주소: 그 주소로 이메일 코드 로그인을 잇는다. */
export interface EmailCodeNeeded { emailCode: string }

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

async function serverError(res: Response, fallback: string): Promise<Error> {
  const body = await res.json().catch(() => null) as { error?: { code?: unknown } } | null;
  return new Error(typeof body?.error?.code === 'string' ? body.error.code : fallback);
}

/** 서버가 Google 로그인을 켜 두었으면 클라이언트 ID, 아니면 null. 연결 실패도 null 이다(버튼을 숨긴다). */
export async function googleClientId(origin: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const res = await fetcher(new URL('/v1/auth/google', origin), { redirect: 'error', signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) return null;
  const body = await res.json().catch(() => null) as { enabled?: unknown; clientId?: unknown } | null;
  return body?.enabled === true && typeof body.clientId === 'string' ? body.clientId : null;
}

/**
 * 시스템 브라우저로 Google 로그인을 열고 127.0.0.1 루프백으로 인가 코드(PKCE)를 받아 서버에 넘긴다.
 * 서버가 비밀키로 토큰을 바꾸고 확인된 이메일로 계정을 찾거나 만든다. 앱은 비밀키를 갖지 않는다.
 */
export async function googleSignIn(deps: Deps, consent?: SignupConsent): Promise<HostedTokens | EmailCodeNeeded> {
  const fetcher = deps.fetch ?? fetch;
  const clientId = await googleClientId(deps.origin, fetcher);
  if (!clientId) throw new Error('google_unavailable');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(16).toString('base64url');
  const server = createServer();
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error(desktopMessages('couldNotOpenTheSignInCallback'));
    const redirectUri = 'http://127.0.0.1:' + address.port + '/callback';
    let receive!: (code: string) => void;
    let fail!: (reason: Error) => void;
    const callback = new Promise<string>((resolve, reject) => { receive = resolve; fail = reject; });
    server.on('request', (request, res) => {
      const returned = new URL(request.url ?? '/', redirectUri);
      if (request.method !== 'GET' || returned.pathname !== '/callback' || returned.searchParams.get('state') !== state) {
        res.writeHead(400).end(); return;
      }
      const code = returned.searchParams.get('code');
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(desktopMessages('returnToOpencharacter'));
      if (code) receive(code); else fail(new Error('google_canceled'));
    });
    const url = new URL(GOOGLE_AUTH_URL);
    url.search = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email',
      code_challenge: challenge, code_challenge_method: 'S256', state, prompt: 'select_account',
    }).toString();
    const timer = setTimeout(() => fail(new Error('google_timeout')), deps.timeoutMs ?? 2 * 60_000);
    const onAbort = () => fail(new Error('google_canceled'));
    if (deps.signal?.aborted) onAbort();
    deps.signal?.addEventListener('abort', onAbort, { once: true });
    let code: string;
    try {
      [code] = await Promise.all([callback, deps.open(url.href)]);
    } finally { clearTimeout(timer); deps.signal?.removeEventListener('abort', onAbort); }
    const res = await fetcher(new URL('/v1/auth/google', deps.origin), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, codeVerifier: verifier, redirectUri, ...(consent ? { consent } : {}) }),
      redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 403) {
      const body = await res.clone().json().catch(() => null) as { error?: { code?: unknown }; email?: unknown } | null;
      if (body?.error?.code === 'google_use_email_code' && typeof body.email === 'string') return { emailCode: body.email };
    }
    if (!res.ok) throw await serverError(res, 'google_rejected');
    const data = await res.json().catch(() => null) as Record<string, unknown> | null;
    if (!data || typeof data.accessToken !== 'string' || typeof data.refreshToken !== 'string'
      || typeof data.accountId !== 'string' || typeof data.email !== 'string') throw new Error('verify_invalid_response');
    return { accessToken: data.accessToken, refreshToken: data.refreshToken, accountId: data.accountId, email: data.email };
  } finally { server.close(); server.closeAllConnections(); }
}

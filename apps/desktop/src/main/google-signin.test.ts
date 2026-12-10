import { createHash } from 'node:crypto';
import { currentSignupConsent } from '@opencharacter/core/studio';
import { describe, expect, test, vi } from 'vitest';
import { googleClientId, googleSignIn } from './google-signin.ts';

vi.mock('./locale/messages/desktopMessages.ts', () => ({ desktopMessages: (key: string) => key }));

const ORIGIN = 'https://market.example.org';
const CLIENT_ID = 'oc-desktop.apps.googleusercontent.com';

function market(onSignIn: (body: Record<string, unknown>) => Response = () => Response.json({ accessToken: 'at', refreshToken: 'rt', accountId: 'acct', email: 'writer@example.com' })) {
  const posts: Record<string, unknown>[] = [];
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const target = new URL(String(url));
    expect(target.origin).toBe(ORIGIN);
    if (!init?.method) return Response.json({ enabled: true, clientId: CLIENT_ID });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    posts.push(body);
    return onSignIn(body);
  }) as unknown as typeof fetch;
  return { fetcher, posts };
}

/** 브라우저 대신 Google 이 돌려보내는 주소를 루프백에 직접 연다. */
function browser(reply: (auth: URL) => URLSearchParams) {
  const opened: URL[] = [];
  return { opened, open: async (href: string) => {
    const auth = new URL(href);
    opened.push(auth);
    const back = new URL(auth.searchParams.get('redirect_uri')!);
    back.search = reply(auth).toString();
    const res = await fetch(back);
    expect(res.status).toBe(200);
  } };
}

describe('googleSignIn', () => {
  test('PKCE 로 Google 을 열고 받은 코드를 verifier·루프백 주소와 함께 서버에 넘긴다', async () => {
    const m = market();
    const b = browser(auth => new URLSearchParams({ code: 'g-code', state: auth.searchParams.get('state')! }));
    const tokens = await googleSignIn({ origin: ORIGIN, open: b.open, fetch: m.fetcher }, currentSignupConsent());
    expect(tokens).toEqual({ accessToken: 'at', refreshToken: 'rt', accountId: 'acct', email: 'writer@example.com' });
    const auth = b.opened[0]!;
    expect(auth.origin + auth.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(auth.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(auth.searchParams.get('scope')).toBe('openid email');
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
    expect(auth.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    const sent = m.posts[0]!;
    expect(sent.code).toBe('g-code');
    expect(sent.redirectUri).toBe(auth.searchParams.get('redirect_uri'));
    expect(createHash('sha256').update(String(sent.codeVerifier)).digest('base64url')).toBe(auth.searchParams.get('code_challenge'));
    expect(sent.consent).toEqual(currentSignupConsent());
  });

  test('state 가 다른 응답은 받지 않고, 사용자가 취소하면 google_canceled', async () => {
    const m = market();
    const opened: URL[] = [];
    const open = async (href: string) => {
      const auth = new URL(href);
      opened.push(auth);
      const forged = new URL(auth.searchParams.get('redirect_uri')!);
      forged.search = new URLSearchParams({ code: 'forged', state: 'other' }).toString();
      expect((await fetch(forged)).status).toBe(400);
      const back = new URL(auth.searchParams.get('redirect_uri')!);
      back.search = new URLSearchParams({ error: 'access_denied', state: auth.searchParams.get('state')! }).toString();
      await fetch(back);
    };
    await expect(googleSignIn({ origin: ORIGIN, open, fetch: m.fetcher })).rejects.toThrow('google_canceled');
    expect(m.posts).toHaveLength(0);
  });

  test('서버가 거절하면 서버 오류 코드를 그대로 올린다', async () => {
    const m = market(() => Response.json({ error: { code: 'consent_required' } }, { status: 400 }));
    const b = browser(auth => new URLSearchParams({ code: 'g-code', state: auth.searchParams.get('state')! }));
    await expect(googleSignIn({ origin: ORIGIN, open: b.open, fetch: m.fetcher })).rejects.toThrow('consent_required');
  });

  test('Google 이 보증하지 않는 주소면 토큰 대신 그 주소로 이메일 코드를 이으라고 돌려준다', async () => {
    const m = market(() => Response.json({ error: { code: 'google_use_email_code' }, email: 'writer@example.com' }, { status: 403 }));
    const b = browser(auth => new URLSearchParams({ code: 'g-code', state: auth.searchParams.get('state')! }));
    expect(await googleSignIn({ origin: ORIGIN, open: b.open, fetch: m.fetcher }, currentSignupConsent())).toEqual({ emailCode: 'writer@example.com' });
  });

  test('취소 신호가 오면 기다리지 않고 google_canceled 로 끝낸다', async () => {
    const m = market();
    const controller = new AbortController();
    const pending = googleSignIn({ origin: ORIGIN, open: async () => { setTimeout(() => controller.abort(), 10); }, fetch: m.fetcher, signal: controller.signal });
    await expect(pending).rejects.toThrow('google_canceled');
    expect(m.posts).toHaveLength(0);
  });

  test('응답이 오지 않으면 시간 초과로 끝내고 루프백을 닫는다', async () => {
    const m = market();
    await expect(googleSignIn({ origin: ORIGIN, open: async () => {}, fetch: m.fetcher, timeoutMs: 50 })).rejects.toThrow('google_timeout');
  });
});

describe('googleClientId', () => {
  test('꺼져 있거나 연결이 안 되면 null', async () => {
    expect(await googleClientId(ORIGIN, (async () => Response.json({ enabled: false })) as unknown as typeof fetch)).toBeNull();
    expect(await googleClientId(ORIGIN, (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch)).toBeNull();
    expect(await googleClientId(ORIGIN, (async () => Response.json({ enabled: true, clientId: CLIENT_ID })) as unknown as typeof fetch)).toBe(CLIENT_ID);
  });
});

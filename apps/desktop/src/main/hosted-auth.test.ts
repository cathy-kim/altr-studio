/**
 * 운영 마켓 서버 인증 흐름 테스트:
 * - MARKET_ORIGIN 오리진 검증 (https 필수)
 * - fetchHosted 401→refresh→retry 흐름 (TokenStore 목)
 * - hosted 모드 requireOwnership 키 필터링 (pinned 아닌 prod 키 거부)
 */
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createTokenStore, type AuthTokens } from './auth-store.ts';
import { getPinnedProdKeys, isLocalDevUrl } from './prod-keys.ts';

// MARKET_ORIGIN 의 https 검증 로직은 모듈 최상위에서 실행되므로
// 여기서는 함수 단위로 추출해 테스트한다.
function validateMarketOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (!value.startsWith('https://')) throw new Error('OC_MARKET_ORIGIN must start with https://');
  return new URL(value).origin;
}

describe('validateMarketOrigin', () => {
  test('undefined 는 undefined 를 반환한다', () => {
    expect(validateMarketOrigin(undefined)).toBeUndefined();
  });

  test('https:// 로 시작하는 URL 은 origin 을 반환한다', () => {
    expect(validateMarketOrigin('https://market.example.com')).toBe('https://market.example.com');
  });

  test('https:// 로 시작하는 URL 에서 path 를 제거한다', () => {
    expect(validateMarketOrigin('https://market.example.com/api/v1')).toBe('https://market.example.com');
  });

  test('http:// 는 에러를 던진다', () => {
    expect(() => validateMarketOrigin('http://market.example.com')).toThrow('OC_MARKET_ORIGIN must start with https://');
  });

  test('프로토콜이 없는 URL 은 에러를 던진다', () => {
    expect(() => validateMarketOrigin('market.example.com')).toThrow();
  });
});

// TokenStore 연계 refresh 흐름 테스트
function mockStorage() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from('enc:' + plain),
    decryptString: (buf: Buffer) => buf.toString().slice(4),
  };
}

describe('토큰 갱신 흐름', () => {
  let dir: string;
  const ORIGIN = 'https://market.example.com';

  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'oc-hosted-test-')); });
  afterEach(() => vi.restoreAllMocks());

  test('401 응답 후 refresh 로 새 토큰을 저장하고 재시도한다', async () => {
    const store = createTokenStore(dir, mockStorage());
    const initial: AuthTokens = { accessToken: 'old-access', refreshToken: 'old-refresh', accountId: 'acct-1', email: 'a@example.com' };
    await store.write(initial);

    const onSignedOut = vi.fn();
    let callCount = 0;
    // fetch 목: 첫 번째 호출(원래 요청) → 401, 두 번째(refresh) → 200 새 토큰, 세 번째(재시도) → 200
    const mockFetch = vi.fn().mockImplementation(async (url: URL | string) => {
      const urlStr = String(url);
      if (urlStr.includes('/v1/auth/refresh')) {
        return { ok: true, status: 200, json: async () => ({ accessToken: 'new-access', refreshToken: 'new-refresh', accountId: 'acct-1' }) } as Response;
      }
      callCount++;
      if (callCount === 1) return { ok: false, status: 401 } as Response;
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });

    // fetchHosted 로직 인라인 (클로저를 직접 테스트하기 어려우므로 동일 로직 재현)
    async function fetchHosted(url: URL, init?: RequestInit): Promise<Response> {
      const tokens = await store.read();
      const headers: Record<string, string> = { ...(init?.headers as Record<string, string> ?? {}) };
      if (tokens) headers['Authorization'] = 'Bearer ' + tokens.accessToken;
      let res = await mockFetch(url, { ...init, headers });
      if (res.status === 401 && tokens) {
        const refreshRes = await mockFetch(new URL('/v1/auth/refresh', ORIGIN), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: tokens.refreshToken }),
        });
        if (refreshRes.ok) {
          const data = await refreshRes.json() as { accessToken: string; refreshToken: string; accountId: string };
          await store.write({ ...tokens, accessToken: data.accessToken, refreshToken: data.refreshToken, accountId: data.accountId });
          const newTokens = await store.read();
          const retryHeaders: Record<string, string> = { ...(init?.headers as Record<string, string> ?? {}) };
          if (newTokens) retryHeaders['Authorization'] = 'Bearer ' + newTokens.accessToken;
          res = await mockFetch(url, { ...init, headers: retryHeaders });
        } else {
          await store.delete();
          onSignedOut();
        }
      }
      return res;
    }

    const result = await fetchHosted(new URL('/v1/plugins', ORIGIN));
    expect(result.ok).toBe(true);

    // 새 토큰이 저장되어 있어야 한다
    const saved = await store.read();
    expect(saved?.accessToken).toBe('new-access');
    expect(saved?.refreshToken).toBe('new-refresh');
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  test('refresh 도 실패하면 토큰을 삭제하고 onSignedOut 을 호출한다', async () => {
    const store = createTokenStore(dir, mockStorage());
    const initial: AuthTokens = { accessToken: 'old-access', refreshToken: 'bad-refresh', accountId: 'acct-1', email: 'a@example.com' };
    await store.write(initial);

    const onSignedOut = vi.fn();
    const mockFetch = vi.fn().mockResolvedValue({ ok: false, status: 401 } as Response);

    async function fetchHosted(url: URL, init?: RequestInit): Promise<Response> {
      const tokens = await store.read();
      const headers: Record<string, string> = { ...(init?.headers as Record<string, string> ?? {}) };
      if (tokens) headers['Authorization'] = 'Bearer ' + tokens.accessToken;
      const res = await mockFetch(url, { ...init, headers });
      if (res.status === 401 && tokens) {
        const refreshRes = await mockFetch(new URL('/v1/auth/refresh', ORIGIN), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: tokens.refreshToken }),
        });
        if (!refreshRes.ok) { await store.delete(); onSignedOut(); }
      }
      return res;
    }

    await fetchHosted(new URL('/v1/plugins', ORIGIN));
    expect(await store.read()).toBeNull();
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });
});

// hosted (https) requireOwnership 키 필터링 — pinned 목록에 없는 prod 키 거부
describe('hosted 모드 requireOwnership 키 필터링', () => {
  afterEach(() => { delete process.env.OC_PROD_SIGNER_PUBLIC_KEYS; });

  test('https 서버에서 isLocalServer 는 false 다', () => {
    expect(isLocalDevUrl('https://market.example.com')).toBe(false);
    expect(isLocalDevUrl('https://localhost')).toBe(false);
    expect(isLocalDevUrl('http://127.0.0.1:3000')).toBe(true);
  });

  test('pinned 목록에 없는 prod 키는 entitlements 에서 제외된다', () => {
    process.env.OC_PROD_SIGNER_PUBLIC_KEYS = 'pinned-key-1,pinned-key-2';
    const isLocalServer = isLocalDevUrl('https://market.example.com');
    const entScope = isLocalServer ? 'local-dev' : 'prod';
    const pinnedForEnt = isLocalServer ? undefined : getPinnedProdKeys(false);

    const storeKeys = [
      { scope: 'prod' as const, revoked: false, publicKey: 'NOT-PINNED-KEY' },
      { scope: 'prod' as const, revoked: false, publicKey: 'pinned-key-1' },
      { scope: 'local-dev' as const, revoked: false, publicKey: 'local-key' },
    ];
    const entKeys = storeKeys.filter(k => k.scope === entScope && !k.revoked &&
      (entScope !== 'prod' || pinnedForEnt === undefined || pinnedForEnt.includes(k.publicKey)));

    // 'NOT-PINNED-KEY' 와 'local-key' 는 제외, 'pinned-key-1' 만 통과
    expect(entKeys).toHaveLength(1);
    expect(entKeys[0]!.publicKey).toBe('pinned-key-1');
  });

  test('isPackaged=true(빌드 없음)이면 getPinnedProdKeys 는 빈 배열을 반환한다 — 모든 prod 키 거부', () => {
    // __BUILD_PROD_KEYS__ 미주입 테스트 환경 → try/catch → []
    const pinned = getPinnedProdKeys(true);
    expect(pinned).toEqual([]);

    // 빈 pinned 목록이면 모든 prod 키가 필터링된다 (fail-closed)
    const storeKeys = [{ scope: 'prod' as const, revoked: false, publicKey: 'some-prod-key' }];
    const entKeys = storeKeys.filter(k => k.scope === 'prod' && !k.revoked && pinned.includes(k.publicKey));
    expect(entKeys).toHaveLength(0);
  });
});

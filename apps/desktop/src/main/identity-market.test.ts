import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PluginStore } from '@opencharacter/node/studio';
import { afterEach, expect, test, vi } from 'vitest';
import { desktopMarket } from './plugin-market.ts';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { vi.unstubAllGlobals(); while (cleanups.length) await cleanups.pop()!(); });

async function market(respond: (path: string, init?: RequestInit) => Response) {
  const home = await mkdtemp(join(tmpdir(), 'oc-identity-market-'));
  cleanups.push(() => rm(home, { recursive: true, force: true }));
  const calls: { path: string; method: string; auth: string | null }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    calls.push({ path, method: init?.method ?? 'GET', auth: new Headers(init?.headers).get('Authorization') });
    return respond(path, init);
  }));
  const { images } = desktopMarket(new PluginStore(home), async () => null,
    { OC_SERVER_URL: 'http://127.0.0.1:8765', OC_SERVER_BEARER: 'fixture', OC_SERVER_ACCOUNT_ID: 'reader' });
  return { images, calls };
}

test('성인 인증은 로컬 서버에서 Stripe Identity 세션을 만들고 verify.stripe.com 주소만 돌려준다', async () => {
  const { images, calls } = await market(() => Response.json({ sessionId: 'vs_test_1', url: 'https://verify.stripe.com/start/test_1' }));
  await expect(images.verifyAdult!()).resolves.toBe('https://verify.stripe.com/start/test_1');
  expect(calls).toEqual([{ path: '/v1/identity/session', method: 'POST', auth: 'Bearer fixture' }]);
});

test('Stripe 가 아닌 주소와 서버 거절은 사람이 읽는 오류로 바꾼다', async () => {
  let reply = Response.json({ sessionId: 'vs_test_1', url: 'https://evil.example/start' });
  const { images } = await market(() => reply);
  await expect(images.verifyAdult!()).rejects.toThrow('성인 인증 주소를 확인할 수 없습니다.');
  reply = Response.json({ error: { code: 'already_verified' } }, { status: 409 });
  await expect(images.verifyAdult!()).rejects.toThrow('이미 성인 인증을 마쳤습니다.');
  reply = Response.json({ error: { code: 'stripe_test_key_required' } }, { status: 503 });
  await expect(images.verifyAdult!()).rejects.toThrow('Stripe 테스트 키가 없어');
});

test('이미지 상태를 읽기 전에 진행 중인 성인 인증을 반영하고, 그 조회가 실패해도 상태는 읽는다', async () => {
  const status = { balance: 1, price: 1, adultVerified: true, adultEnabled: false };
  const { images, calls } = await market(path => path === '/v1/identity/status'
    ? Response.json({ error: { code: 'internal_error' } }, { status: 500 }) : Response.json(status));
  await expect(images.status()).resolves.toEqual(status);
  expect(calls.map(c => c.path)).toEqual(['/v1/identity/status', '/v1/images/status']);
});

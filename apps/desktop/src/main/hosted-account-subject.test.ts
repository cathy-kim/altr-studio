import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { PluginStore } from '@opencharacter/node/studio';
import type { TokenStore } from './auth-store.ts';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

async function hostedMarket(signedIn: string, served: string) {
  vi.stubEnv('OC_MARKET_ORIGIN', 'https://market.example.com');
  vi.resetModules();
  const { desktopMarket } = await import('./plugin-market.ts');
  const sent: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: URL | string, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/account') return Response.json({ id: served });
    sent.push(new Headers(init?.headers).get('X-OC-Account') ?? '');
    return Response.json({ error: { code: 'not_found' } }, { status: 404 });
  }));
  const tokens: TokenStore = { read: async () => ({ accessToken: 'a', refreshToken: 'r', accountId: signedIn, email: 'r@example.com' }),
    write: async () => undefined, delete: async () => undefined } as unknown as TokenStore;
  const home = await mkdtemp(join(tmpdir(), 'oc-hosted-subject-'));
  const market = desktopMarket(new PluginStore(home), async () => null, {}, false, undefined, undefined, false, false, tokens);
  return { market, sent };
}

test('운영 마켓에 로그인한 계정으로 팩 상점 계정을 확인하고 요청한다', async () => {
  const { market, sent } = await hostedMarket('acct-1', 'acct-1');
  await expect(market.packs.confirmAccount!()).resolves.toBeUndefined();
  await expect(market.packs.packListing('sample-pack', 'product')).resolves.toBeNull();
  expect(sent).toEqual(['acct-1']);
});

test('서버가 다른 계정이라고 하면 403 account_mismatch 로 막는다', async () => {
  const { market } = await hostedMarket('acct-1', 'acct-2');
  await expect(market.packs.confirmAccount!()).rejects.toMatchObject({ status: 403, code: 'account_mismatch' });
});

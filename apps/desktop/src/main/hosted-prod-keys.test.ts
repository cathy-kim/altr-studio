import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { PluginStore } from '@opencharacter/node/studio';
import type { TokenStore } from './auth-store.ts';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

const PINNED = 'A'.repeat(43);
const OTHER = 'B'.repeat(43);

async function hostedMarket(served: unknown) {
  vi.stubEnv('OC_MARKET_ORIGIN', 'https://market.example.com');
  vi.stubEnv('OC_PROD_SIGNER_PUBLIC_KEYS', PINNED);
  vi.resetModules();
  const { desktopMarket } = await import('./plugin-market.ts');
  let keyCalls = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: URL | string) => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/keys') { keyCalls++; return Response.json(served); }
    if (path === '/v1/account') return Response.json({ id: 'acct-1' });
    if (path === '/v1/entitlements') return Response.json({ active: [], revoked: [] });
    return Response.json({ error: { code: 'not_found' } }, { status: 404 });
  }));
  const tokens = { read: async () => ({ accessToken: 'a', refreshToken: 'r', accountId: 'acct-1', email: 'r@example.com' }),
    write: async () => undefined, delete: async () => undefined } as unknown as TokenStore;
  const store = new PluginStore(await mkdtemp(join(tmpdir(), 'oc-hosted-keys-')));
  const market = desktopMarket(store, async () => null, {}, false, undefined, undefined, false, false, tokens);
  const item = { pluginId: 'sample-pack', version: '1.0.0', rating: '15' } as Parameters<typeof market.packs.requireOwnership>[0];
  return { market, store, item, keyCalls: () => keyCalls };
}

test('운영 마켓 이용권 확인 전에 고정한 공개 키와 같은 서버 키만 저장한다', async () => {
  const { market, store, item, keyCalls } = await hostedMarket([
    { kid: 'k1', scope: 'prod', publicKey: PINNED },
    { kid: 'evil', scope: 'prod', publicKey: OTHER },
    { kid: 'dev', scope: 'local-dev', publicKey: PINNED },
  ]);
  await expect(market.packs.requireOwnership(item)).rejects.toThrow();
  expect(store.keys()).toEqual([{ kid: 'k1', scope: 'prod', publicKey: PINNED }]);
  await expect(market.packs.requireOwnership(item)).rejects.toThrow();
  expect(keyCalls()).toBe(1);
});

test('고정 키와 맞는 서버 키가 없으면 아무것도 저장하지 않는다', async () => {
  const { market, store, item } = await hostedMarket([{ kid: 'evil', scope: 'prod', publicKey: OTHER }]);
  await expect(market.packs.requireOwnership(item)).rejects.toThrow();
  expect(store.keys()).toEqual([]);
});

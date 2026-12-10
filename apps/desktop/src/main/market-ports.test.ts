import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { PluginStore } from '@opencharacter/node/studio';
import { createPluginHost } from './plugin-host.ts';
import { desktopMarket, type MarketPorts } from './plugin-market.ts';
import { PackRequestError } from './pack-transport.ts';

// 본 앱 확장(지갑·구매 권한·크레딧 표지·게시 묶기·대화)을 끼우지 않은 마켓 연결과 플러그인 호스트(Studio 단독 빌드)의 동작.
const dirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});
async function home(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'oc-market-ports-'));
  dirs.push(dir);
  return dir;
}
const builtinDir = join(import.meta.dirname, '../../../../plugins/builtin');
async function listingManifest() {
  const manifest = { ...JSON.parse(await readFile(join(builtinDir, 'humanize/plugin.json'), 'utf8')), id: 'example', command: '/example' };
  manifest.permissions.fs = { read: [], write: [] };
  return manifest;
}

test('확장이 없으면 지갑은 이 기기 기록 없이 비고, 구매 권한이 필요한 팩은 받지 않으며, 크레딧 표지가 없다', async () => {
  const dir = await home();
  const market = desktopMarket(new PluginStore(dir), async () => null, {});
  expect(await market.catalog.wallet!()).toMatchObject({ localOnly: true, usage: [] });
  expect(market.coverCredit).toBeUndefined();
  expect(market.hosted).toMatchObject({ headers: { 'Content-Type': 'application/json' } });
  expect(market.hosted.base).toBeUndefined();

  const served = desktopMarket(new PluginStore(dir), async () => null, { OC_SERVER_URL: 'https://market.example.test' });
  const item = { pluginId: 'paid', version: '1.0.0', rating: 'all' as const };
  const owned = await served.packs.requireOwnership(item as Parameters<typeof served.packs.requireOwnership>[0]).catch((error: unknown) => error);
  expect(owned).toBeInstanceOf(PackRequestError);
  expect(owned).toMatchObject({ status: 403 });
  expect(served.hosted.base).toBe('https://market.example.test');
});

test('확장이 없으면 로컬 작품을 마켓에 올리지 않고, 서버에 보내기 전에 막는다', async () => {
  const dir = await home();
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ id: 'example' }));
  const { catalog } = desktopMarket(new PluginStore(dir), async () => null, { OC_SERVER_URL: 'http://127.0.0.1:3456', OC_SERVER_BEARER: 'fixture' });
  await expect(catalog.author.register({ manifest: await listingManifest(), localPackId: 'story', originConfirmed: true }))
    .rejects.toThrow(/로컬 작품|local works/);
  expect(request).not.toHaveBeenCalled();
});

test('본 앱 확장을 끼우면 지갑 기록·로컬 작품 묶기를 그 포트로 한다', async () => {
  const dir = await home();
  const usage = [{ at: 1, model: 'haiku', subscription: 'claude', total: 0, id: 'turn' }];
  const wallet = vi.fn(() => ({ setAccount: vi.fn(), usage: () => usage }));
  const bundle = vi.fn(async () => new Uint8Array([1]));
  const ports = { wallet, publish: { bundle, excerpt: vi.fn() } } as unknown as MarketPorts;
  const store = new PluginStore(dir);
  const { catalog } = desktopMarket(store, async () => null, { OC_SERVER_URL: 'http://127.0.0.1:3456', OC_SERVER_BEARER: 'fixture' },
    false, undefined, undefined, false, true, undefined, undefined, undefined, undefined, ports);
  expect(wallet).toHaveBeenCalledWith(join(store.home, 'db.sqlite'), expect.objectContaining({ OC_SERVER_URL: 'http://127.0.0.1:3456' }));
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ ok: true }, { status: 503 }));
  expect(await catalog.wallet!()).toMatchObject({ localOnly: true, remoteUnavailable: true, usage });
  await catalog.author.register({ manifest: await listingManifest(), localPackId: 'story', originConfirmed: true }).catch(() => undefined);
  expect(bundle).toHaveBeenCalledWith(store.home, 'story', expect.objectContaining({ id: 'example' }), expect.objectContaining({ localPackId: 'story' }));
});

test('대화 확장이 없는 플러그인 호스트는 대화 안 플러그인 메뉴·결제 계정이 없고, 대화 그림 요청을 대화의 작품 없이 거절한다', async () => {
  const dir = await home();
  const host = await createPluginHost({ home: dir, builtinDir, workerUrl: new URL(import.meta.url), pick: async () => null, isolated: true,
    engine: { getPack: async () => undefined, connections: async () => [] }, connections: async () => [], connector: () => { throw new Error('unexpected'); } });
  try {
    expect(host.api.chatTools).toBeUndefined();
    expect(host.api.saveBillingAccount).toBeUndefined();
    await expect(host.images.generate({ prompt: '장면', adult: false, pluginId: 'paid', conversationId: 'talk', idempotencyKey: 'chat-image' })).rejects.toThrow();
  } finally { host.close(); }
});

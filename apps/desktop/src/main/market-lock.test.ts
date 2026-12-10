import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PluginStore } from '@opencharacter/node/studio';
import { afterEach, expect, test, vi } from 'vitest';
import { desktopMarket } from './plugin-market.ts';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { vi.unstubAllGlobals(); while (cleanups.length) await cleanups.pop()!(); });

async function market(settings: object | undefined, respond: () => Response) {
  const home = await mkdtemp(join(tmpdir(), 'oc-market-lock-'));
  cleanups.push(() => rm(home, { recursive: true, force: true }));
  if (settings) await writeFile(join(home, 'settings.json'), JSON.stringify(settings));
  const sent: (string | null)[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string | URL, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get('X-OC-Market'));
    return respond();
  }));
  const locks: unknown[] = [];
  const { images, packs } = desktopMarket(new PluginStore(home), async () => null,
    { OC_SERVER_URL: 'http://127.0.0.1:8765', OC_SERVER_BEARER: 'fixture', OC_SERVER_ACCOUNT_ID: 'reader' },
    false, undefined, undefined, false, true, undefined, undefined, undefined, lock => locks.push(lock));
  return { images, packs, sent, locks };
}
const status = { balance: 1, price: 1, adultVerified: true, adultEnabled: false };
const reply = (headers: Record<string, string>) => () => Response.json(status, { headers });

test('서버가 시장 변경을 잠금으로 무시하면 같은 잠금 시각에 한 번만 알리고 적용 시장을 기억한다', async () => {
  const until = '2026-12-02T00:00:00.000Z';
  const { images, packs, locks } = await market({ locale: 'ja', market: 'JP' },
    reply({ 'X-OC-Market-Applied': 'US', 'X-OC-Market-Locked-Until': until }));
  await images.status();
  await images.status();
  expect(locks).toEqual([{ requested: 'JP', applied: 'US', until }]);
  expect(packs.appliedMarket?.()).toBe('US');
  await expect(packs.currentMarket?.()).resolves.toBe('JP');
});

test('요청한 시장이 그대로 적용되면 안내하지 않는다', async () => {
  const { images, locks } = await market({ locale: 'ja', market: 'JP' }, reply({ 'X-OC-Market-Applied': 'JP' }));
  await images.status();
  expect(locks).toEqual([]);
});

test('온보딩이 끝나기 전에는 시장 헤더를 보내지 않고 끝난 뒤에 보낸다', async () => {
  const pending = await market(undefined, reply({}));
  await pending.images.status();
  expect(pending.sent.length).toBeGreaterThan(0);
  expect(pending.sent.every(v => v === null)).toBe(true);
  const done = await market({ locale: 'ja', market: 'JP' }, reply({}));
  await done.images.status();
  expect(done.sent.length).toBeGreaterThan(0);
  expect(done.sent.every(v => v === 'JP')).toBe(true);
});

import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { readOcpack, type PluginManifest } from '@opencharacter/core/studio';
import { PluginStore, sha256Tag } from '@opencharacter/node/studio';
import { desktopMarket } from './plugin-market.ts';
import { bundleFreePack, freeExcerpt, freePublish } from './publish-free.ts';

// Studio 단독 메인의 무료 게시 묶기: 이 컴퓨터의 작품을 무료·전체 이용가로만 마켓에 올린다.
const dirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

const listing: PluginManifest = {
  manifestVersion: 1, id: 'seoha', version: '0.1.0', name: '책방', command: '/seoha',
  contains: { skills: [], mcp: [] }, chat: true, runs_on: ['desktop'], tools: [], license: 'derivative-attribution',
  author: { id: 'author', name: '작가' }, price: { mode: 'free' },
  permissions: { fs: { read: [], write: [] }, cost: 'subscription', accounts: [], net: [], adult: false },
};

/** 견본 작품(CC-BY-4.0·전체 이용가)의 파일. */
const WORK_FILES: Record<string, string> = {
  'pack.json': JSON.stringify({
    id: 'seoha', version: '0.1.0', name: '비 오는 날의 책방', kind: 'character', creator: 'opencharacter',
    rating: 'all', price: 0, license: 'CC-BY-4.0', recommendedProviders: ['claude'],
  }),
  'character.yaml': [
    'id: seoha', 'name: 서하', 'persona: 책방 주인. 말수가 적지만 다정하다.', 'speech: 차분한 존댓말.',
    'greeting: "어서 오십시오."', 'examples:', '  - user: 무슨 책을 파나요?', '    character: 소설이 많습니다.',
  ].join('\n'),
  'lorebook/hanyang.yaml': ['- id: hanyang', '  keys: [한양, 도성]', '  content: 한양은 세책점이 유행이다.'].join('\n'),
};

/** 견본 작품을 home/packs/seoha 에 둔다. */
async function homeWithWork() {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'oc-publish-free-')));
  dirs.push(home);
  const dir = join(home, 'packs', 'seoha');
  for (const [path, text] of Object.entries(WORK_FILES)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
  return { home, raw: JSON.parse(WORK_FILES['pack.json']!), manifestPath: join(dir, 'pack.json') };
}

test('무료·전체 이용가 작품을 원본 라이선스 그대로 가격 0 인 pack.ocpack 으로 묶고, 발췌본도 만든다', async () => {
  const { home, raw } = await homeWithWork();
  const built = await readOcpack(await bundleFreePack(home, raw.id, listing), sha256Tag);
  expect(built.ok && built.manifest).toMatchObject({ id: 'seoha', license: 'CC-BY-4.0', price: 0 });
  expect(built.ok && built.files['character.yaml']).toBeTruthy();
  expect(await freeExcerpt(home, raw.id, { ...listing, id: 'seoha-world' }, 'world')).toHaveProperty(['skills/excerpt/SKILL.md']);
});

test('유료 가격·19세 등급·다른 판·맞지 않는 라이선스·비공개 초안·폴더 밖 id 는 묶지 않는다', async () => {
  const { home, raw, manifestPath } = await homeWithWork();
  await expect(bundleFreePack(home, raw.id, { ...listing, price: { mode: 'once', krw: 3900 } })).rejects.toThrow(/무료/);
  await expect(freeExcerpt(home, raw.id, { ...listing, price: { mode: 'once', krw: 3900 } }, 'world')).rejects.toThrow(/무료/);
  await expect(bundleFreePack(home, raw.id, { ...listing, permissions: { ...listing.permissions, adult: true } })).rejects.toThrow(/19세/);
  await expect(bundleFreePack(home, raw.id, { ...listing, version: '9.9.9' })).rejects.toThrow(/달라/);
  await expect(bundleFreePack(home, raw.id, { ...listing, license: 'personal' })).rejects.toThrow(/라이선스/);
  await expect(bundleFreePack(home, '../seoha', { ...listing, id: '../seoha' })).rejects.toThrow(/ID|id/);
  await writeFile(manifestPath, JSON.stringify({ ...raw, rating: '19' }));
  await expect(bundleFreePack(home, raw.id, listing)).rejects.toThrow(/19세/);
  await writeFile(manifestPath, JSON.stringify({ ...raw, license: 'private' }));
  await expect(bundleFreePack(home, raw.id, listing)).rejects.toThrow(/라이선스/);
  await writeFile(manifestPath, JSON.stringify({ ...raw, signature: { alg: 'ed25519', keyId: 'unknown', sig: 'AAAA' } }));
  await expect(bundleFreePack(home, raw.id, listing)).rejects.toThrow(/서명/);
});

test('무료 게시 포트를 끼운 마켓 연결(Studio 단독 메인)은 로컬 작품을 묶어 서버에 올린다', async () => {
  const { home, raw, manifestPath } = await homeWithWork();
  const store = new PluginStore(home);
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ id: raw.id }));
  const { catalog } = desktopMarket(store, async () => null, { OC_SERVER_URL: 'http://127.0.0.1:3456', OC_SERVER_BEARER: 'fixture' },
    false, undefined, undefined, false, true, undefined, undefined, undefined, undefined, { publish: freePublish });
  await catalog.author.register({ manifest: listing, localPackId: raw.id, originConfirmed: true, licenseConfirmed: true });
  const upload = request.mock.calls.find(([url]) => String(url).endsWith('/plugins'));
  expect(upload?.[1]).toMatchObject({ method: 'POST' });
  // 19세 작품은 서버에 보내기 전에 막는다(유료 가격은 위 단위 시험이 본다).
  request.mockClear();
  await writeFile(manifestPath, JSON.stringify({ ...raw, rating: '19' }));
  await expect(catalog.author.register({ manifest: listing, localPackId: raw.id, originConfirmed: true })).rejects.toThrow(/19세/);
  expect(request.mock.calls.filter(([url]) => String(url).endsWith('/plugins'))).toEqual([]);
});

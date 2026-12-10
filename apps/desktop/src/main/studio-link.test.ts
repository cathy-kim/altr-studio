// Studio 작업 공유 링크의 데스크톱 쪽: 요약만 올리고(회차 본문 제외), 주소는 만든 기기에만 적어 두고, 재발급·취소·열람을 서버 계약대로 부른다.
// 서버는 가짜 요청 함수로 대신한다(실제 서버 계약은 서버 쪽 시험이 본다).
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STUDIO_LINK_PATHS, type Pack } from '@opencharacter/core/studio';
import { expect, test, vi } from 'vitest';
import { createStudioLink, studioLinkWebOrigin } from './studio-link.ts';
// Windows 에는 POSIX 권한 비트가 없어 Node 가 쓰기 가능한 파일·폴더를 늘 0o666 으로 보고한다(소유자 한정은 사용자 프로필 폴더 ACL 이 맡는다). 거기서는 읽기 전용이 아닌지만 본다.
const OWNER_ONLY = process.platform === 'win32' ? 0o666 : 0o600;

const TOKEN = 'T'.repeat(43);
const pack = {
  manifest: { id: 'rune-children', name: '룬의 아이들', version: '1', kind: 'story', creator: 'c', rating: 'all', price: 0, license: 'x' },
  characters: [{ id: 'lun', name: '룬', persona: '요약', speech: '말투', greeting: '시작 글', examples: [] }],
  lore: [{ id: 'l', keys: ['k'], content: '세계관' }],
  story: { variables: [], episodes: [{ id: 'e1', title: '1화', body: '회차 본문 원문' }] },
} as unknown as Pack;
const info = (token?: string) => ({ link: { linkId: 'L1', packId: 'rune-children', revision: 1, createdAt: 1, updatedAt: 1, ...(token ? { token } : {}) } });

function setup(features: string[] = ['studio-link']) {
  let exists = false;
  const bodies: unknown[] = [];
  const request = vi.fn(async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (path === 'account') return json({ features });
    if (path === 'studio-links/packs/rune-children') return json(exists ? info() : { link: null });
    if (path === 'studio-links' && method === 'POST') {
      const body = JSON.parse(String(init.body)) as { rotate?: boolean };
      bodies.push(body);
      const first = !exists || body.rotate;
      exists = true;
      return json(info(first ? TOKEN : undefined), first ? 201 : 200);
    }
    if (path === 'studio-links/L1' && method === 'DELETE') { exists = false; return new Response(null, { status: 204 }); }
    if (path === 'studio-links/open') {
      const token = (JSON.parse(String(init.body)) as { token: string }).token;
      if (token !== TOKEN) throw Object.assign(new Error('not_found'), { status: 404 });
      return json({ snapshot: { version: 1, packId: 'rune-children', title: '룬의 아이들', characters: [], bonds: [], lore: [], factions: [], places: [], timeline: [] }, revision: 1, updatedAt: 1 });
    }
    return json({});
  });
  const home = mkdtempSync(join(tmpdir(), 'oc-link-'));
  const link = createStudioLink({ home, request, readPack: async () => pack, webOrigin: 'https://app.example.invalid' });
  return { link, request, bodies, home };
}

test('서버가 studio-link 를 알리지 않으면 꺼져 있다', async () => {
  expect(await setup([]).link.state('rune-children')).toEqual({ enabled: false });
});

test('받는 웹 앱 주소는 빌드 값이 없으면 env 를 쓰고, 없거나 https·로컬이 아니면 비어 링크가 꺼진다', async () => {
  expect(studioLinkWebOrigin({ OC_WEB_ORIGIN: 'https://app.example.test/x' })).toBe('https://app.example.test');
  expect(studioLinkWebOrigin({ OC_WEB_ORIGIN: 'http://127.0.0.1:5173' })).toBe('http://127.0.0.1:5173');
  expect(studioLinkWebOrigin({ OC_WEB_ORIGIN: 'http://app.example.test' })).toBe('');
  expect(studioLinkWebOrigin({})).toBe('');
  const { request } = setup(['studio-link']);
  const off = createStudioLink({ home: mkdtempSync(join(tmpdir(), 'oc-link-')), request, readPack: async () => undefined, webOrigin: '' });
  expect(await off.state('rune-children')).toEqual({ enabled: false });
  expect(request).not.toHaveBeenCalled();
});

test('만들면 요약만 올리고 주소를 이 기기에 적는다(권한 0600), 다시 올려도 주소는 그대로다', async () => {
  const s = setup();
  expect(await s.link.state('rune-children')).toEqual({ enabled: true });
  const made = await s.link.publish('rune-children');
  expect(made.link?.url).toBe('https://app.example.invalid/s#' + TOKEN);
  const sent = JSON.stringify(s.bodies[0]);
  for (const secret of ['회차 본문 원문', '시작 글', '말투']) expect(sent).not.toContain(secret);
  expect(sent).toContain('세계관');
  const file = join(s.home, 'studio-links', 'rune-children.json');
  expect(statSync(file).mode & 0o777).toBe(OWNER_ONLY);
  expect(readFileSync(file, 'utf8')).toContain(TOKEN);
  const again = await s.link.publish('rune-children');
  expect(again.link?.url).toBe(made.link?.url);
  expect(s.bodies[1]).not.toHaveProperty('rotate');
});

test('재발급은 rotate 로 부르고, 취소하면 서버에서 지우고 기기의 주소도 지운다', async () => {
  const s = setup();
  await s.link.publish('rune-children');
  await s.link.rotate('rune-children');
  expect(s.bodies[1]).toMatchObject({ rotate: true });
  expect(await s.link.revoke('rune-children')).toEqual({ enabled: true });
  expect(s.request).toHaveBeenCalledWith(STUDIO_LINK_PATHS.link('L1').replace('/v1/', ''), { method: 'DELETE' });
  expect(() => readFileSync(join(s.home, 'studio-links', 'rune-children.json'))).toThrow();
});

test('열기: 주소 전체나 토큰만 받고, 형식이 틀리거나 서버가 404 면 같은 안내 오류다', async () => {
  const s = setup();
  expect((await s.link.open('https://app.example.invalid/s#' + TOKEN)).snapshot.title).toBe('룬의 아이들');
  expect((await s.link.open(' ' + TOKEN + ' ')).revision).toBe(1);
  await expect(s.link.open('not-a-token')).rejects.toThrow('링크');
  await expect(s.link.open('B'.repeat(43))).rejects.toThrow('링크');
});

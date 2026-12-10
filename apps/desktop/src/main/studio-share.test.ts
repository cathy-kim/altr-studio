// 작품 단위 공유의 데스크톱 쪽: 보기 역할은 읽기 전용·저장 거절, 소유자·편집자 저장은 base 리비전과 함께 새 묶음을 올리고,
// 처음 초대할 때 작품을 공유 대상으로 올린다. 서버는 가짜 요청 함수로 대신한다(실제 서버 계약은 서버 쪽 시험이 본다).
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WORK_SHARE_REVISION_HEADER, type StudioEditor } from '@opencharacter/core/studio';
import { expect, test, vi } from 'vitest';
import { createStudioShare, withWorkShare } from './studio-share.ts';

const summary = (access: 'owner' | 'edit' | 'view', revision = 1) => ({ workId: 'w1', packId: 'seoha', title: '서하', access, revision, owner: 'ow***@example.invalid', updatedAt: 1 });
const detail = (access: 'owner' | 'edit' | 'view', revision = 1) => ({ work: summary(access, revision), members: [{ kind: 'owner', id: 'a', name: 'owner', access: 'owner' }] });

function fakeServer(access: 'owner' | 'edit' | 'view') {
  const calls: { path: string; method: string; revision: string | null }[] = [];
  const request = vi.fn(async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ path, method, revision: new Headers(init.headers).get(WORK_SHARE_REVISION_HEADER) });
    const json = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { headers });
    if (path === 'account') return json({ features: ['share'] });
    if (path === 'shares' && method === 'POST') return json(detail('owner'));
    if (path === 'shares') return json({ works: [summary(access)] });
    if (path === 'shares/accept') return json({ work: summary(access) });
    if (path === 'shares/works/w1/bundle' && method === 'GET') return new Response(new Uint8Array([1, 2]), { headers: { [WORK_SHARE_REVISION_HEADER]: '3' } });
    if (path === 'shares/works/w1/bundle') return json({ revision: Number(new Headers(init.headers).get(WORK_SHARE_REVISION_HEADER)) + 1 });
    if (path === 'shares/works/w1/invites') return json(detail('owner'));
    return json(detail(access));
  });
  return { calls, request };
}

function setup(access: 'owner' | 'edit' | 'view') {
  const server = fakeServer(access);
  const packs = new Set<string>();
  const home = mkdtempSync(join(tmpdir(), 'oc-share-'));
  const share = createStudioShare({ home, request: server.request, bundle: async () => new Uint8Array([9]),
    importOcpack: async () => { packs.add('seoha'); return { ok: true, pack: { id: 'seoha' } }; },
    removePack: async id => { packs.delete(id); }, hasPack: async id => packs.has(id) });
  const save = vi.fn(async () => undefined);
  const editor = withWorkShare({ save, assets: async () => [], bundle: async () => new Uint8Array(), create: async () => 'x' } as StudioEditor, share);
  return { server, share, editor, save, packs, home };
}

test('보기 역할로 받은 작품은 읽기 전용으로 열리고 저장이 편집기에 닿지 않는다', async () => {
  const s = setup('view');
  expect(await s.share.accept(' '.repeat(2) + 'A'.repeat(43))).toBe('seoha');
  expect(s.server.calls.find(call => call.path === 'shares/accept')).toBeTruthy();
  expect(await s.editor.access!('seoha')).toMatchObject({ editable: false });
  await expect(s.editor.save('seoha', { section: 'lore', previous: [], value: [] })).rejects.toThrow();
  expect(s.save).not.toHaveBeenCalled();
});

test('편집 역할의 저장은 받은 리비전을 base 로 새 묶음을 올리고, 다음 저장은 새 리비전을 쓴다', async () => {
  const s = setup('edit');
  await s.share.open('w1');
  expect(await s.editor.access!('seoha')).toEqual({ editable: true });
  await s.editor.save('seoha', { section: 'lore', previous: [], value: [] });
  await s.editor.save('seoha', { section: 'lore', previous: [], value: [] });
  expect(s.server.calls.filter(call => call.method === 'PUT').map(call => call.revision)).toEqual(['3', '4']);
});

test('소유자는 처음 초대할 때 작품을 올리고, 공유하지 않은 작품의 저장은 서버에 가지 않는다', async () => {
  const s = setup('owner');
  await s.editor.save('seoha', { section: 'lore', previous: [], value: [] });
  expect(s.server.calls.filter(call => call.path.startsWith('shares'))).toEqual([]);
  const state = await s.share.invite('seoha', 'guest@example.invalid', 'edit');
  expect(state).toMatchObject({ enabled: true, access: 'owner', workId: 'w1' });
  expect(s.server.calls.filter(call => call.path.startsWith('shares')).map(call => call.method + ' ' + call.path)).toEqual(['POST shares', 'POST shares/works/w1/invites']);
  await s.editor.save('seoha', { section: 'lore', previous: [], value: [] });
  expect(s.server.calls.at(-1)).toMatchObject({ method: 'PUT', revision: '1' });
});

test('내가 소유자로 공유한 작품이나 다른 공유로 받은 같은 id 의 작품은 받은 작품으로 덮지 않는다', async () => {
  const owner = setup('edit');
  owner.packs.add('seoha');
  await owner.share.invite('seoha', 'guest@example.invalid', 'edit');
  await expect(owner.share.open('w1')).rejects.toThrow();
  expect(owner.packs.has('seoha')).toBe(true);
  expect(owner.server.calls.some(call => call.path === 'shares/works/w1/bundle' && call.method === 'GET')).toBe(false);
});

test('최신 내용 받기: 서버 리비전이 앞서면 이 기기 내용을 백업한 뒤 받아 들이고, 이미 최신이면 그대로 둔다', async () => {
  const s = setup('edit');
  await s.share.open('w1');
  expect(await s.share.state('seoha')).toMatchObject({ revision: 3, latest: 1 });
  // 링크를 낡은 리비전으로 되돌려 다른 사람이 먼저 저장한 상황을 만든다.
  const linkFile = join(s.home, 'studio-shares', 'seoha.json');
  writeFileSync(linkFile, JSON.stringify({ ...JSON.parse(readFileSync(linkFile, 'utf8')), revision: 2 }));
  const pulled = await s.share.pull('seoha');
  expect(pulled).toMatchObject({ pulled: true, revision: 3 });
  expect(pulled.backup && existsSync(pulled.backup)).toBe(true);
  expect([...readFileSync(pulled.backup!)]).toEqual([9]);
  expect(JSON.parse(readFileSync(linkFile, 'utf8'))).toMatchObject({ revision: 3, access: 'edit' });
  expect(await s.share.pull('seoha')).toEqual({ pulled: false, revision: 3 });
  expect(readdirSync(join(s.home, 'studio-shares', 'backups'))).toHaveLength(1);
});

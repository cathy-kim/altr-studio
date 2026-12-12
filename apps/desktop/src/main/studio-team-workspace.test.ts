// 워크스페이스(팀)의 데스크톱 쪽: 팀 작품 목록대로 보관함 맞추기(공유 묶음 경로), 내 작품을 팀으로 옮기기,
// 저장 전 노드 잠금 확인, 마지막 작업공간 복원. 서버는 가짜 요청 함수로 대신한다(실제 서버 계약은 서버 쪽 시험이 본다).
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { WORK_SHARE_REVISION_HEADER, type StudioEditor, type WorkPresenceResponse } from '@opencharacter/core/studio';
import { expect, test, vi } from 'vitest';
import { createStudioShare, withWorkShare } from './studio-share.ts';
import { createStudioWorkspace, releaseLocksOnQuit, STUDIO_WORKSPACE_CURRENT_FILE, withWorkLocks } from './studio-team-workspace.ts';
import { desktopMessages } from './locale/messages/desktopMessages.ts';

const summary = { id: 'ws1', name: '팀', logoUrl: null, role: 'edit' as const, members: 2, createdAt: 1, updatedAt: 1 };
const work = (workId: string, packId: string, access: 'owner' | 'edit' | 'view', revision = 3) => ({
  workId, packId, title: packId, access, revision, owner: 'ow***@example.invalid', updatedAt: 1,
  visibility: 'workspace' as const, manage: false, link: false, status: 'draft' as const, assignee: null,
});
const httpError = (status: number) => Object.assign(new Error('HTTP ' + status), { status });

interface FakeOptions {
  works?: ReturnType<typeof work>[];
  workspaces?: typeof summary[];
  /** 접속 표시: 하트비트 본문을 받아 응답(또는 던질 상태 코드)을 돌려준다. */
  presence?: (body: { node?: string; editing: boolean }) => WorkPresenceResponse | number;
  offline?: boolean;
  /** 서버 묶음의 리비전(받기 응답 헤더). */
  bundleRevision?: number;
}

function fakeServer(options: FakeOptions = {}) {
  const calls: { path: string; method: string; body?: unknown }[] = [];
  const request = vi.fn(async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, ...(body !== undefined ? { body } : {}) });
    if (options.offline) throw new TypeError('fetch failed');
    const json = (value: unknown) => new Response(JSON.stringify(value));
    if (path === 'account') return json({ features: ['share', 'workspace'] });
    if (path === 'workspaces' && method === 'GET') return json({ workspaces: options.workspaces ?? [summary] });
    if (path === 'workspaces' && method === 'POST') return json({ workspace: { ...summary, id: 'ws2', role: 'admin' }, members: [] });
    if (path === 'workspaces/ws2/invites') return json({ workspace: { ...summary, id: 'ws2', role: 'admin' }, members: [], skipped: [{ email: 'me@example.invalid', reason: 'self' }] });
    if (/^workspaces\/ws\d\/works(\?.*)?$/.test(path)) return json({ works: options.works ?? [] });
    if (path === 'workspaces/ws1/works/w-own' && method === 'DELETE') return json({ works: [] });
    if (path === 'workspaces/ws1/leave') return json({ ok: true });
    if (path === 'shares' && method === 'POST') return json({ work: { ...work('w-own', 'mine', 'owner', 1), visibility: undefined, manage: undefined, link: undefined, status: undefined, assignee: undefined }, members: [] });
    const bundle = path.match(/^shares\/works\/([\w-]+)\/bundle$/);
    if (bundle && method === 'GET') return new Response(new Uint8Array([1]), { headers: { [WORK_SHARE_REVISION_HEADER]: String(options.bundleRevision ?? 3) } });
    if (bundle) return json({ revision: Number(new Headers(init.headers).get(WORK_SHARE_REVISION_HEADER)) + 1 });
    const presence = path.match(/^shares\/works\/([\w-]+)\/presence$/);
    if (presence) {
      const answer = options.presence ? options.presence(body) : 404;
      if (typeof answer === 'number') throw httpError(answer);
      return json(answer);
    }
    const detail = path.match(/^shares\/works\/([\w-]+)$/);
    if (detail) return json({ work: { workId: detail[1], packId: 'seoha', title: 'seoha', access: 'edit', revision: 3, owner: 'o', updatedAt: 1 }, members: [] });
    throw httpError(404);
  });
  return { calls, request };
}

function setup(options: FakeOptions = {}, home = mkdtempSync(join(tmpdir(), 'oc-team-'))) {
  const server = fakeServer(options);
  const packs = new Set<string>();
  let importing = '';
  const share = createStudioShare({ home, request: server.request, bundle: async () => new Uint8Array([9]),
    importOcpack: async path => { importing = basename(path, '.ocpack'); packs.add(importing); return { ok: true, pack: { id: importing } }; },
    removePack: async id => { packs.delete(id); }, hasPack: async id => packs.has(id) });
  const workspace = createStudioWorkspace({ home, request: server.request, share });
  const save = vi.fn(async () => undefined);
  const editor = withWorkLocks(withWorkShare({ save, assets: async () => [], bundle: async () => new Uint8Array(), create: async () => 'x' } as StudioEditor, share), workspace);
  const linkFile = (packId: string) => join(home, 'studio-shares', packId + '.json');
  return { home, server, packs, share, workspace, editor, save, linkFile };
}

const lore = (id: string, text: string) => ({ id, keys: [id], content: text });
const loreEdit = { section: 'lore' as const, previous: [lore('town', 'a')], value: [lore('town', 'b')] };

test('팀 작품 목록대로 이 기기 보관함을 맞춘다: 없는 작품은 받고, 같은 id 의 내 작품은 덮지 않으며, 연결에 workspaceId 를 적는다', async () => {
  const s = setup({ works: [work('w1', 'seoha', 'edit'), work('w2', 'taken', 'view')] });
  s.packs.add('taken');
  expect(await s.workspace.works('ws1', { assignee: 'me', status: 'draft', sort: 'title' })).toHaveLength(2);
  expect(s.server.calls.at(-1)?.path).toBe('workspaces/ws1/works?assignee=me&status=draft&sort=title');
  const synced = await s.workspace.sync('ws1');
  expect(synced).toEqual({ added: ['seoha'], updated: [], skipped: [{ workId: 'w2', packId: 'taken', reason: 'id_in_use' }] });
  expect(s.packs.has('seoha')).toBe(true);
  expect(JSON.parse(readFileSync(s.linkFile('seoha'), 'utf8'))).toEqual({ workId: 'w1', access: 'edit', revision: 3, workspaceId: 'ws1' });
  expect(existsSync(s.linkFile('taken'))).toBe(false);
  // 다시 맞추면 이미 최신이라 아무것도 받지 않는다. 팀 작품의 저장은 기존 공유 흐름(afterSave)으로 올라간다.
  expect(await s.workspace.sync('ws1')).toMatchObject({ added: [], updated: [] });
  await s.editor.save('seoha', { section: 'lore', previous: [], value: [] });
  expect(s.server.calls.filter(call => call.method === 'PUT').map(call => call.path)).toEqual(['shares/works/w1/bundle']);
  expect(JSON.parse(readFileSync(s.linkFile('seoha'), 'utf8'))).toMatchObject({ revision: 4, workspaceId: 'ws1' });
});

test('서버 리비전이 앞선 팀 작품은 백업한 뒤 최신본을 받고, 팀에서 빠진 작품은 팀 표시만 지운다', async () => {
  const s = setup({ works: [work('w1', 'seoha', 'edit')] });
  await s.workspace.sync('ws1');
  const stale = setup({ works: [work('w1', 'seoha', 'edit', 5)], bundleRevision: 5 }, s.home);
  stale.packs.add('seoha');
  expect(await stale.workspace.sync('ws1')).toMatchObject({ updated: ['seoha'] });
  expect(JSON.parse(readFileSync(s.linkFile('seoha'), 'utf8'))).toEqual({ workId: 'w1', access: 'edit', revision: 5, workspaceId: 'ws1' });
  expect(readdirSync(join(s.home, 'studio-shares', 'backups'))).toHaveLength(1);
  const gone = setup({ works: [] }, s.home);
  await gone.workspace.sync('ws1');
  expect(JSON.parse(readFileSync(s.linkFile('seoha'), 'utf8'))).toEqual({ workId: 'w1', access: 'edit', revision: 5 });
});

test('내 작품을 팀으로 옮길 때는 먼저 공유 작품으로 올린 뒤 팀에 넣고, 개인으로 되돌리면 팀 표시를 지운다', async () => {
  const s = setup();
  s.packs.add('mine');
  await s.workspace.addWork('ws1', 'mine', 'members');
  expect(s.server.calls.map(call => call.method + ' ' + call.path)).toEqual(['POST shares', 'POST workspaces/ws1/works']);
  expect(s.server.calls.at(-1)?.body).toEqual({ workId: 'w-own', visibility: 'members' });
  expect(JSON.parse(readFileSync(s.linkFile('mine'), 'utf8'))).toEqual({ workId: 'w-own', access: 'owner', revision: 1, workspaceId: 'ws1' });
  await s.workspace.removeWork('ws1', 'w-own');
  expect(JSON.parse(readFileSync(s.linkFile('mine'), 'utf8'))).toEqual({ workId: 'w-own', access: 'owner', revision: 1 });
});

test('새 워크스페이스: 만들고 초대를 보내고 고른 작품을 옮긴 뒤 지금 작업공간으로 정한다. 옮기지 못한 작품은 failed 에 남는다', async () => {
  const s = setup({ workspaces: [summary, { ...summary, id: 'ws2' }] });
  s.packs.add('mine');
  const created = await s.workspace.create({ name: '팀', invites: { emails: ['me@example.invalid'], role: 'edit' }, packIds: ['mine', 'Bad/Id'] });
  expect(created.workspace.id).toBe('ws2');
  expect(created.skipped).toEqual([{ email: 'me@example.invalid', reason: 'self' }]);
  expect(created.failed.map(item => item.packId)).toEqual(['Bad/Id']);
  expect(s.server.calls.find(call => call.path === 'workspaces/ws2/invites')?.body).toEqual({ emails: ['me@example.invalid'], role: 'edit' });
  expect(await s.workspace.current()).toBe('ws2');
});

test('마지막 작업공간 복원: 다시 열어도 고른 워크스페이스를 돌려주고, 그 사이 나갔으면 개인(null)으로 되돌린다', async () => {
  const s = setup();
  expect(await s.workspace.current()).toBeNull();
  await s.workspace.setCurrent('ws1');
  // 앱을 다시 연 것처럼 같은 home 으로 새로 만든다.
  expect(await setup({}, s.home).workspace.current()).toBe('ws1');
  // 서버에 닿지 않으면 적어 둔 값을 그대로 쓴다.
  expect(await setup({ offline: true }, s.home).workspace.current()).toBe('ws1');
  // 목록에 없으면(나갔거나 내보내짐) 지운다.
  expect(await setup({ workspaces: [] }, s.home).workspace.current()).toBeNull();
  expect(existsSync(join(s.home, STUDIO_WORKSPACE_CURRENT_FILE))).toBe(false);
  await s.workspace.setCurrent('ws1');
  await s.workspace.leave('ws1');
  expect(existsSync(join(s.home, STUDIO_WORKSPACE_CURRENT_FILE))).toBe(false);
});

const peer = (id: string, name: string, node?: string) => ({ id, name, role: 'edit' as const, editing: !!node, ...(node ? { node } : {}), color: 1 });

test('저장 전 잠금 확인: 남이 잡은 노드를 바꾸는 저장은 잡은 사람 이름과 함께 거절하고 편집기에 닿지 않는다', async () => {
  const beats: unknown[] = [];
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => {
    beats.push(body);
    if (body.editing && body.node === 'lore:town') return 409;
    return { peers: [peer('b', 'bo***@example.invalid', 'lore:town')], locks: [{ node: 'lore:town', by: 'b', expiresAt: 9 }], revision: 3, events: [] };
  } });
  await s.workspace.sync('ws1');
  await expect(s.editor.save('seoha', loreEdit)).rejects.toThrow('bo***@example.invalid');
  expect(s.save).not.toHaveBeenCalled();
  expect(s.server.calls.some(call => call.method === 'PUT')).toBe(false);
  // 잠금을 잡으려던 하트비트 뒤, 내 잠금을 그대로 둔 채(잡은 노드가 없으면 editing=false) 다시 읽었다.
  expect(beats).toEqual([{ node: 'lore:town', editing: true }, { editing: false }]);
  // 화면이 보내는 하트비트도 같은 정보를 돌려준다.
  expect(await s.workspace.presence('seoha', { node: 'lore:town', editing: true })).toMatchObject({ workId: 'w1', locked: { node: 'lore:town', by: 'b', name: 'bo***@example.invalid' } });
});

test('저장 전 잠금 확인: 바꾸는 노드를 자동으로 잡고(editing 하트비트) 저장하며, 함께 바꾸는 다른 노드가 남에게 잡혀 있으면 거절한다', async () => {
  const beats: { node?: string; editing: boolean }[] = [];
  let others: { node: string; by: string; expiresAt: number }[] = [];
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => {
    beats.push(body);
    return { peers: [peer('me', 'me@example.invalid', body.node), peer('c', 'ca***@example.invalid')], revision: 3, events: [],
      locks: [...(body.editing && body.node ? [{ node: body.node, by: 'me', expiresAt: 9 }] : []), ...others] };
  } });
  await s.workspace.sync('ws1');
  await s.editor.save('seoha', loreEdit);
  expect(beats).toEqual([{ node: 'lore:town', editing: true }]);
  expect(s.save).toHaveBeenCalledTimes(1);
  // 방금 잡은 노드 하나만 다시 고치면 하트비트를 아낀다.
  await s.editor.save('seoha', loreEdit);
  expect(beats).toHaveLength(1);
  // 두 노드를 같이 바꾸는데 하나가 남의 것이면 거절한다.
  others = [{ node: 'lore:sea', by: 'c', expiresAt: 9 }];
  await expect(s.editor.save('seoha', { section: 'lore', previous: [lore('town', 'b'), lore('sea', 'x')], value: [lore('town', 'c'), lore('sea', 'y')] }))
    .rejects.toThrow('ca***@example.invalid');
  expect(s.save).toHaveBeenCalledTimes(2);
});

test('세계관 노드 잠금(lore:all): 남이 잡고 있으면 로어 항목 저장을 거절하고, 내가 잡고 있으면 한 번 더 확인하고 저장한다', async () => {
  const beats: { node?: string; editing: boolean }[] = [];
  let holder = 'c';
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => {
    beats.push(body);
    return { peers: [peer('me', 'me@example.invalid', body.node), peer('c', 'ca***@example.invalid', 'lore:all')], revision: 3, events: [],
      locks: [...(body.editing && body.node ? [{ node: body.node, by: 'me', expiresAt: 9 }] : []), { node: 'lore:all', by: holder, expiresAt: 9 }] };
  } });
  await s.workspace.sync('ws1');
  await expect(s.editor.save('seoha', loreEdit)).rejects.toThrow('ca***@example.invalid');
  expect(s.save).not.toHaveBeenCalled();
  // 내가 세계관 노드를 잡아도 서버는 남의 로어 항목 잠금과 겹치는지 모르므로 저장 전에 한 번 더 확인한다.
  holder = 'me';
  await s.workspace.presence('seoha', { node: 'lore:all', editing: true });
  beats.length = 0;
  await s.editor.save('seoha', loreEdit);
  expect(beats).toEqual([{ node: 'lore:all', editing: true }]);
  expect(s.save).toHaveBeenCalledTimes(1);
});

test('세계관 노드 잠금(lore:all)을 잡았어도 남이 그 로어 항목(lore:<id>)을 잡고 있으면 저장을 거절한다', async () => {
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => ({
    peers: [peer('me', 'me@example.invalid', body.node), peer('b', 'bo***@example.invalid', 'lore:town')], revision: 3, events: [],
    locks: [...(body.editing && body.node ? [{ node: body.node, by: 'me', expiresAt: 9 }] : []), { node: 'lore:town', by: 'b', expiresAt: 9 }] }) });
  await s.workspace.sync('ws1');
  await s.workspace.presence('seoha', { node: 'lore:all', editing: true });
  await expect(s.editor.save('seoha', loreEdit)).rejects.toThrow('bo***@example.invalid');
  expect(s.save).not.toHaveBeenCalled();
});

test('접속 표시가 꺼졌거나(404) 닿지 않거나 공유 작품이 아니면 잠금 확인이 저장을 막지 않는다', async () => {
  const off = setup({ works: [work('w1', 'seoha', 'edit')] });
  await off.workspace.sync('ws1');
  await off.editor.save('seoha', loreEdit);
  expect(off.save).toHaveBeenCalledTimes(1);
  expect(await off.workspace.presence('seoha', { editing: false })).toBeNull();
  const limited = setup({ works: [work('w1', 'seoha', 'edit')], presence: () => 429 });
  await limited.workspace.sync('ws1');
  await limited.editor.save('seoha', loreEdit);
  expect(limited.save).toHaveBeenCalledTimes(1);
  const local = setup();
  await local.editor.save('alone', loreEdit);
  expect(local.save).toHaveBeenCalledTimes(1);
  expect(local.server.calls).toEqual([]);
});

test('남이 잡은 노드를 만나면 내가 잡고 있던 노드를 다시 보내 내 잠금을 지키며 다시 읽고, 다시 읽기마저 실패하면 "다른 팀원" 으로 거절한다', async () => {
  const beats: { node?: string; editing: boolean }[] = [];
  let reread = true;
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => {
    beats.push(body);
    if (body.editing && body.node === 'lore:sea') return 409;
    if (beats.length > 2 && !reread) return 500;
    return { peers: [peer('me', 'me@example.invalid', 'lore:town'), peer('c', 'ca***@example.invalid', 'lore:sea')], revision: 3, events: [],
      locks: [{ node: 'lore:town', by: 'me', expiresAt: 9 }, { node: 'lore:sea', by: 'c', expiresAt: 9 }] };
  } });
  await s.workspace.sync('ws1');
  await s.editor.save('seoha', loreEdit);
  const sea = { section: 'lore' as const, previous: [lore('sea', 'a')], value: [lore('sea', 'b')] };
  await expect(s.editor.save('seoha', sea)).rejects.toThrow('ca***@example.invalid');
  expect(beats).toEqual([{ node: 'lore:town', editing: true }, { node: 'lore:sea', editing: true }, { node: 'lore:town', editing: true }]);
  reread = false;
  await expect(s.editor.save('seoha', sea)).rejects.toThrow(desktopMessages('studioNodeLocked', { name: desktopMessages('anotherTeamMember') }));
  expect(s.save).toHaveBeenCalledTimes(1);
});

test('창 닫기·종료: 잡은 노드 잠금을 모두 풀고(실패는 넘김), before-quit 은 해제가 끝나거나 제한 시간이 지날 때까지 한 번 미룬다', async () => {
  const beats: { workId: string; body: unknown }[] = [];
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => {
    beats.push({ workId: 'w1', body });
    return { peers: [], locks: [{ node: 'lore:town', by: 'me', expiresAt: 9 }], revision: 3, events: [] };
  } });
  await s.workspace.sync('ws1');
  await s.editor.save('seoha', loreEdit);
  await s.workspace.releaseAll();
  expect(beats.at(-1)?.body).toEqual({ editing: false });
  const count = beats.length;
  await s.workspace.releaseAll();
  expect(beats).toHaveLength(count);
  // 요청이 실패해도 던지지 않는다.
  const failing = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => body.editing ? { peers: [], locks: [], revision: 3, events: [] } : 500 });
  await failing.workspace.sync('ws1');
  await failing.editor.save('seoha', loreEdit);
  await expect(failing.workspace.releaseAll()).resolves.toBeUndefined();

  const listeners: ((event: { preventDefault(): void }) => void)[] = [];
  const app = { on: (_event: 'before-quit', listener: (event: { preventDefault(): void }) => void) => { listeners.push(listener); }, quit: vi.fn() };
  let finish: () => void = () => undefined;
  const release = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const start = releaseLocksOnQuit(app, release, 60_000);
  void start();
  const prevented = vi.fn();
  listeners[0]!({ preventDefault: prevented });
  listeners[0]!({ preventDefault: prevented });
  expect(prevented).toHaveBeenCalledTimes(2);
  expect(release).toHaveBeenCalledTimes(1);
  expect(app.quit).not.toHaveBeenCalled();
  finish();
  await vi.waitFor(() => expect(app.quit).toHaveBeenCalledTimes(1));
  listeners[0]!({ preventDefault: prevented });
  expect(prevented).toHaveBeenCalledTimes(2);
  // 해제가 끝나지 않아도 제한 시간이 지나면 끝낸다.
  const stuck = { on: app.on, quit: vi.fn() };
  listeners.length = 0;
  releaseLocksOnQuit(stuck, () => new Promise<void>(() => undefined), 5);
  listeners[0]!({ preventDefault: () => undefined });
  await vi.waitFor(() => expect(stuck.quit).toHaveBeenCalledTimes(1));
});

test('창 닫기 순간 잡기 하트비트가 처리 중이면 그것이 끝난 뒤에 푼다(늦게 닿은 잡기가 잠금을 남기지 않는다)', async () => {
  const order: string[] = [];
  let answer: () => void = () => undefined;
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => {
    order.push(body.editing ? 'lock' : 'release');
    return { peers: [], locks: body.editing ? [{ node: 'lore:town', by: 'me', expiresAt: 9 }] : [], revision: 3, events: [] };
  } });
  await s.workspace.sync('ws1');
  const slow = s.server.request.getMockImplementation()!;
  s.server.request.mockImplementation(async (path: string, init?: RequestInit) => {
    if (/presence$/.test(path) && typeof init?.body === 'string' && JSON.parse(init.body).editing) await new Promise<void>(resolve => { answer = resolve; });
    return slow(path, init);
  });
  const saving = s.editor.save('seoha', loreEdit);
  await vi.waitFor(() => expect(s.server.request).toHaveBeenLastCalledWith(expect.stringMatching(/presence$/), expect.anything()));
  const releasing = s.workspace.releaseAll();
  await new Promise(resolve => setTimeout(resolve, 10));
  expect(order).toEqual([]);
  answer();
  await Promise.all([saving, releasing]);
  expect(order).toEqual(['lock', 'release']);
});

test('창을 닫은(releaseAll) 직후 늦게 온 렌더러 하트비트는 잠금을 다시 잡지 않고, 시간이 지나면 다시 잡는다', async () => {
  const bodies: unknown[] = [];
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => { bodies.push(body); return { peers: [], locks: [], revision: 3, events: [] }; } });
  await s.workspace.sync('ws1');
  await s.workspace.presence('seoha', { node: 'lore:town', editing: true });
  await s.workspace.releaseAll();
  await s.workspace.presence('seoha', { node: 'lore:town', editing: true, since: 5 });
  expect(bodies.at(-1)).toEqual({ editing: false, since: 5 });
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(Date.now() + 5_000);
    await s.workspace.presence('seoha', { node: 'lore:town', editing: true });
    expect(bodies.at(-1)).toEqual({ node: 'lore:town', editing: true });
  } finally { vi.useRealTimers(); }
});

test('창을 닫는 중의 저장은 잠금을 새로 잡지 않고 읽기만 해서 확인한다: 남이 잡은 노드면 거절, 아니면 저장한다', async () => {
  const bodies: { node?: string; editing: boolean }[] = [];
  let others: { node: string; by: string; expiresAt: number }[] = [];
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => {
    bodies.push(body);
    return { peers: [peer('c', 'ca***@example.invalid', 'lore:town')], locks: others, revision: 3, events: [] };
  } });
  await s.workspace.sync('ws1');
  await s.workspace.releaseAll();
  bodies.length = 0;
  others = [{ node: 'lore:town', by: 'c', expiresAt: 9 }];
  await expect(s.editor.save('seoha', loreEdit)).rejects.toThrow('ca***@example.invalid');
  expect(s.save).not.toHaveBeenCalled();
  others = [];
  await s.editor.save('seoha', loreEdit);
  expect(s.save).toHaveBeenCalledTimes(1);
  expect(bodies).toEqual([{ editing: false }, { editing: false }]);
});

test('창을 닫는 중의 저장 확인은 해제가 늦어 남은 내 잠금(닫기 전에 알던 내 id)을 남의 것으로 보지 않는다', async () => {
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => ({
    peers: [peer('me', 'me@example.invalid', 'lore:town')], revision: 3, events: [],
    // 해제(editing=false)가 서버에 닿지 않은 것처럼 내 잠금이 계속 남는다.
    locks: [{ node: 'lore:town', by: 'me', expiresAt: 9 }] }) });
  await s.workspace.sync('ws1');
  await s.workspace.presence('seoha', { node: 'lore:town', editing: true });
  await s.workspace.releaseAll();
  await s.editor.save('seoha', loreEdit);
  expect(s.save).toHaveBeenCalledTimes(1);
});

test('계정이 바뀌면(accountChanged) 앞 계정으로 알던 내 id 를 잊어, 닫는 중 저장 확인이 그 잠금을 남의 것으로 본다. 이름을 모르면 "다른 팀원"', async () => {
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: () => ({
    peers: [], revision: 3, events: [], locks: [{ node: 'lore:town', by: 'me', expiresAt: 9 }] }) });
  await s.workspace.sync('ws1');
  await s.workspace.presence('seoha', { node: 'lore:town', editing: true });
  s.workspace.accountChanged();
  await s.workspace.releaseAll();
  await expect(s.editor.save('seoha', loreEdit)).rejects.toThrow(desktopMessages('studioNodeLocked', { name: desktopMessages('anotherTeamMember') }));
  expect(s.save).not.toHaveBeenCalled();
});

test('계정이 바뀌면(accountChanged) 앞 계정으로 잡은 노드의 저장 전 빠른 통과를 하지 않고 다시 확인한다', async () => {
  const beats: { node?: string; editing: boolean }[] = [];
  const s = setup({ works: [work('w1', 'seoha', 'edit')], presence: body => {
    beats.push(body);
    return { peers: [], revision: 3, events: [], locks: body.editing && body.node ? [{ node: body.node, by: 'me', expiresAt: 9 }] : [] };
  } });
  await s.workspace.sync('ws1');
  await s.editor.save('seoha', loreEdit);
  await s.editor.save('seoha', loreEdit);
  // 열린 상태에서는 방금 잡은 노드만 바꾸는 저장이 하트비트 없이 지나간다.
  expect(beats).toHaveLength(1);
  s.workspace.accountChanged();
  await s.editor.save('seoha', loreEdit);
  expect(beats).toHaveLength(2);
  expect(s.save).toHaveBeenCalledTimes(3);
});

test('보기 권한 작품은 데스크톱 편집기가 저장을 막고 편집기에 닿지 않는다', async () => {
  const s = setup({ works: [work('w1', 'seoha', 'view')] });
  await s.workspace.sync('ws1');
  await expect(s.editor.save('seoha', loreEdit)).rejects.toThrow(desktopMessages('sharedWorkIsViewOnly'));
  expect(s.save).not.toHaveBeenCalled();
});

test('경로에 들어가는 id 는 글자·숫자·_·- 만 받는다(. 과 .. 거절), 작품 id 는 팩 id 규칙, 초대 토큰은 길이만 본다', async () => {
  const s = setup();
  for (const run of [() => s.workspace.get('..'), () => s.workspace.works('.'), () => s.workspace.setRole('ws1', '..', 'view'),
    () => s.workspace.works('ws1', { assignee: '../x' }), () => s.workspace.presence('..', { editing: false }), () => s.workspace.addWork('ws1', 'Bad/Id'),
    () => s.workspace.accept(' ')]) {
    await expect(run()).rejects.toThrow(desktopMessages('unknownPluginRequest'));
  }
  expect(s.server.calls).toEqual([]);
  await s.workspace.decline('token.with.dots~').catch(() => undefined);
  expect(s.server.calls.at(-1)).toMatchObject({ path: 'workspaces/decline', body: { token: 'token.with.dots~' } });
});

test('나가거나 내보내진 팀의 연결을 정리한다: 팀 표시를 지우고 소유자가 아닌 작품은 보기로 낮춘다', async () => {
  const s = setup({ works: [work('w1', 'seoha', 'edit')] });
  s.packs.add('mine');
  await s.workspace.sync('ws1');
  await s.workspace.addWork('ws1', 'mine');
  await s.workspace.setCurrent('ws1');
  await s.workspace.leave('ws1');
  expect(JSON.parse(readFileSync(s.linkFile('seoha'), 'utf8'))).toEqual({ workId: 'w1', access: 'view', revision: 3 });
  expect(JSON.parse(readFileSync(s.linkFile('mine'), 'utf8'))).toEqual({ workId: 'w-own', access: 'owner', revision: 1 });
  expect(await s.editor.access!('seoha')).toMatchObject({ editable: false });
  // 다시 열 때 목록에서 빠진 것을 알아차린 경우도 같다.
  const again = setup({ works: [work('w1', 'seoha', 'edit')] });
  await again.workspace.sync('ws1');
  await again.workspace.setCurrent('ws1');
  expect(await setup({ workspaces: [] }, again.home).workspace.current()).toBeNull();
  expect(JSON.parse(readFileSync(again.linkFile('seoha'), 'utf8'))).toEqual({ workId: 'w1', access: 'view', revision: 3 });
});

import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { worldHash, type World } from '@brnd-corp/altr-world-format';
import { beforeEach, describe, expect, test } from 'vitest';
import type { SafeStorageProvider } from './auth-store.ts';
import { WORLD_AUTH_FILE } from './studio-world-auth.ts';
import {
  STUDIO_WORLD_CHANNEL, WORLD_SUBMITS_FILE, createStudioWorld, createWorldPublisher, registerStudioWorldIpc, worldCaller,
  type WorldCall, type WorldCallerAuth,
} from './studio-world-publish.ts';
import { WORLD_PREVIEWS_FILE, createWorldPreview } from './studio-world-preview.ts';
import { createStudioWorldClient, isStudioWorldWire } from '../plugin-wire.ts';
import type { WorldPublishApi } from '../../../../packages/ui/src/screens/plugins/studio/world/WorldPublishBar.tsx';

const ORIGIN = 'http://127.0.0.1:9';
let home: string;
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), 'oc-world-publish-')); });

function world(extra: Partial<World> = {}): World {
  return {
    format: 'segye.world/1', name: '비 오는 책방', tagline: '', lang: 'ko', lore: '', tier: 'teen',
    npcs: [{ id: 'seoha', name: '서하', age: 30, persona: '책방 주인. 비가 오면 손님을 오래 붙잡아 둔다.', speech: '짧은 존댓말.' }],
    episodes: [{ id: 'rain', name: '비 오는 밤', cast: ['seoha'], premise: '손님이 비를 피해 들어온다.', opening: '빗소리가 처마를 두드린다.' }],
    ...extra,
  };
}

interface Call { name: string; args: Record<string, unknown> }
type Reply = { data: Record<string, unknown>; isError?: boolean } | 'lost';
/** World MCP 도구를 흉내 낸다. 도구마다 응답 함수를 둔다. 'lost' 는 서버는 처리했지만 응답이 오지 않은 경우다. */
function fakeTools(replies: Record<string, (args: Record<string, unknown>) => Reply>) {
  const calls: Call[] = [];
  const call: WorldCall = async (name, args) => {
    calls.push({ name, args });
    const reply = replies[name]?.(args) ?? { data: { error: 'unknown_tool' }, isError: true };
    if (reply === 'lost') throw new Error('socket hang up');
    return { data: reply.data, isError: reply.isError ?? false };
  };
  return { calls, call, names: () => calls.map(c => c.name) };
}

/** 정상 World: create_world 는 정규화한 world 를, submit_world 는 제출 줄을 돌려준다. */
function okWorld(overrides: Record<string, (args: Record<string, unknown>) => Reply> = {}) {
  const stored: { id: number; world: unknown; at: string }[] = [];
  return {
    stored,
    replies: {
      create_world: (args: Record<string, unknown>) => ({ data: { ok: true, world: args.world, bytes: 100, charged: 0 } }),
      submit_world: (args: Record<string, unknown>) => {
        const row = { id: 40 + stored.length, world: args.world, at: new Date(Date.now()).toISOString() };
        stored.push(row);
        return { data: { ok: true, submission: { id: row.id, name: (args.world as World).name, status: 'approved', at: row.at, updatedAt: row.at } } };
      },
      unpublish_world: (args: Record<string, unknown>) => ({ data: { ok: true, submission: { id: args.id, name: '비 오는 책방', status: 'rejected', reviewReason: 'withdrawn' } } }),
      ...overrides,
    },
  };
}

const readLedger = async () => JSON.parse(await readFile(join(home, WORLD_SUBMITS_FILE), 'utf8')) as { entries: Record<string, unknown>[] };

describe('올리기(create_world → submit_world)', () => {
  test('검사 → 보내기 직전 해시·시각 기록 → 공개 신청 → 결과를 기록한다', async () => {
    const server = okWorld();
    const tools = fakeTools(server.replies);
    const publisher = createWorldPublisher({ call: tools.call, home, now: () => Date.parse('2026-12-11T00:00:00Z') });
    const result = await publisher.submit(world());
    expect(result).toEqual({ ok: true, submission: expect.objectContaining({ id: 40, status: 'approved' }) });
    expect(tools.names()).toEqual(['create_world', 'submit_world']);
    const ledger = await readLedger();
    expect(ledger.entries).toEqual([expect.objectContaining({
      hash: await worldHash(tools.calls[1]!.args.world), name: '비 오는 책방', at: '2026-12-11T00:00:00.000Z', state: 'ok', id: 40, status: 'approved',
    })]);
  });

  test('응답이 유실되면 다시 보내지 않고 my_submissions{id} 의 세계 해시로 성공을 판정한다', async () => {
    const sentAt = Date.parse('2026-12-11T00:00:00Z');
    const mine = world();
    const server = okWorld({
      submit_world: () => 'lost',
      my_submissions: args => args.id === undefined
        ? { data: { submissions: [
          { id: 7, name: '비 오는 책방', status: 'approved', at: '2026-12-10T00:00:00.000Z' },
          { id: 8, name: '비 오는 책방', status: 'approved', at: '2026-12-11T00:00:01.000Z' },
          { id: 9, name: '비 오는 책방', status: 'approved', at: '2026-12-11T00:00:02.000Z' },
        ] } }
        : { data: { submission: { id: args.id, name: '비 오는 책방', status: 'approved', at: '2026-12-11T00:00:01.000Z',
          world: args.id === 9 ? { ...mine, lore: '다른 세계' } : mine } } },
    });
    const tools = fakeTools(server.replies);
    const publisher = createWorldPublisher({ call: tools.call, home, now: () => sentAt });
    const result = await publisher.submit(mine);
    expect(result).toEqual({ ok: true, submission: expect.objectContaining({ id: 8, status: 'approved' }) });
    expect(tools.calls.filter(c => c.name === 'submit_world')).toHaveLength(1);
    // 보낸 시각 이전 줄(7)은 열어 보지 않는다.
    expect(tools.calls.filter(c => c.name === 'my_submissions').map(c => c.args.id)).toEqual([undefined, 9, 8]);
    expect((await readLedger()).entries).toEqual([expect.objectContaining({ state: 'ok', id: 8 })]);
  });

  test('해시가 맞는 줄이 없으면 unconfirmed 로 두고, 같은 세계를 다시 눌러도 resend 없이는 보내지 않는다', async () => {
    const server = okWorld({ submit_world: () => 'lost', my_submissions: () => ({ data: { submissions: [] } }) });
    const tools = fakeTools(server.replies);
    const publisher = createWorldPublisher({ call: tools.call, home, now: () => Date.parse('2026-12-11T00:00:00Z') });
    expect(await publisher.submit(world())).toEqual({ ok: false, code: 'unconfirmed' });
    expect(await publisher.submit(world())).toEqual({ ok: false, code: 'unconfirmed' });
    expect(tools.calls.filter(c => c.name === 'submit_world')).toHaveLength(1);
    expect((await readLedger()).entries).toEqual([expect.objectContaining({ state: 'sent' })]);
    // 사용자가 목록을 보고 다시 보내기를 고르면 그때만 보낸다.
    await publisher.submit(world(), { resend: true });
    expect(tools.calls.filter(c => c.name === 'submit_world')).toHaveLength(2);
  });

  test('나중에 다시 확인해서 들어간 것이 보이면 그 id 를 성공으로 기록하고 보내지 않는다', async () => {
    let lost = true;
    const mine = world();
    const server = okWorld({
      submit_world: () => 'lost',
      my_submissions: args => {
        if (lost) return { data: { submissions: [] } };
        return args.id === undefined
          ? { data: { submissions: [{ id: 12, name: mine.name, status: 'pending', at: '2026-12-11T00:00:03.000Z' }] } }
          : { data: { submission: { id: 12, name: mine.name, status: 'pending', at: '2026-12-11T00:00:03.000Z', world: mine } } };
      },
    });
    const tools = fakeTools(server.replies);
    const publisher = createWorldPublisher({ call: tools.call, home, now: () => Date.parse('2026-12-11T00:00:00Z') });
    expect(await publisher.submit(mine)).toEqual({ ok: false, code: 'unconfirmed' });
    lost = false;
    expect(await publisher.submit(mine)).toEqual({ ok: true, submission: expect.objectContaining({ id: 12, status: 'pending' }) });
    expect(tools.calls.filter(c => c.name === 'submit_world')).toHaveLength(1);
  });

  test('creator_required(403)·rate_limited(429) 는 그 코드로 돌려주고 다시 보내지 않는다', async () => {
    for (const [error, status] of [['creator_required', 403], ['rate_limited', 429]] as const) {
      const tools = fakeTools(okWorld({ submit_world: () => ({ data: { error, status }, isError: true }) }).replies);
      const publisher = createWorldPublisher({ call: tools.call, home, now: Date.now });
      expect(await publisher.submit(world())).toEqual({ ok: false, code: error });
      expect(tools.calls.filter(c => c.name === 'submit_world')).toHaveLength(1);
    }
  });

  test('World 검사(create_world)가 거절하면 공개 신청하지 않고 칸별 오류를 돌려준다', async () => {
    const errors = [{ path: 'npcs[0].persona', code: 'too_long', message: '' }];
    const tools = fakeTools(okWorld({ create_world: () => ({ data: { error: 'invalid_world', errors }, isError: true }) }).replies);
    const publisher = createWorldPublisher({ call: tools.call, home, now: Date.now });
    expect(await publisher.submit(world())).toEqual({ ok: false, code: 'invalid_world', errors });
    expect(tools.names()).toEqual(['create_world']);
    await expect(readdir(home)).resolves.toEqual([]);
  });

  test('등급을 고르지 않았거나 이 기기 검사에서 틀리면 World 를 부르지 않는다', async () => {
    const tools = fakeTools(okWorld().replies);
    const publisher = createWorldPublisher({ call: tools.call, home, now: Date.now });
    const { tier: _tier, ...untiered } = world();
    expect(await publisher.submit(untiered)).toEqual({ ok: false, code: 'tier_required', errors: [expect.objectContaining({ path: 'tier' })] });
    expect(await publisher.submit(world({ name: '' }))).toEqual({ ok: false, code: 'invalid_world', errors: expect.arrayContaining([expect.objectContaining({ path: 'name' })]) });
    expect(tools.calls).toEqual([]);
  });

  test('보내는 중에 또 누르면 busy 로 막는다', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const tools = fakeTools(okWorld().replies);
    const slow: WorldCall = async (name, args) => { if (name === 'create_world') await gate; return tools.call(name, args); };
    const publisher = createWorldPublisher({ call: slow, home, now: Date.now });
    const first = publisher.submit(world());
    expect(await publisher.submit(world())).toEqual({ ok: false, code: 'busy' });
    release();
    expect(await first).toMatchObject({ ok: true });
  });

  test('내 제출 목록과 내리기(unpublish_world)', async () => {
    const tools = fakeTools(okWorld({ my_submissions: () => ({ data: { submissions: [{ id: 3, name: 'a', status: 'pending', at: '2026-12-11T00:00:00.000Z' }] } }) }).replies);
    const publisher = createWorldPublisher({ call: tools.call, home, now: Date.now });
    expect(await publisher.submissions()).toEqual({ ok: true, submissions: [{ id: 3, name: 'a', status: 'pending', at: '2026-12-11T00:00:00.000Z' }] });
    expect(await publisher.unpublish(3)).toEqual({ ok: true, submission: expect.objectContaining({ id: 3, status: 'rejected', reviewReason: 'withdrawn' }) });
    expect(tools.calls.at(-1)).toEqual({ name: 'unpublish_world', args: { id: 3 } });
  });
});

/** World /mcp 를 흉내 낸 fetch: JSON-RPC initialize·tools/call 과 HTTP 상태(401·403·429)를 낸다. */
function fakeMcp(tools: Record<string, (args: Record<string, unknown>) => { data: Record<string, unknown>; isError?: boolean }>) {
  const state = { valid: new Set(['access-1']), statuses: [] as number[], requests: [] as string[] };
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  const fetch = async (raw: string, init: { body?: string; headers?: Record<string, string> } = {}) => {
    const url = new URL(raw);
    if (url.pathname !== '/mcp') return json(404, {});
    const authorization = init.headers?.Authorization ?? '';
    state.requests.push(authorization);
    const forced = state.statuses.shift();
    if (forced === 403) return json(403, { error: 'invite_required' });
    if (forced === 429) return json(429, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'rate_limited' } });
    if (forced === 401 || !state.valid.has(authorization.replace(/^Bearer /, ''))) {
      return json(401, { error: 'invalid_token' }, { 'WWW-Authenticate': `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"` });
    }
    const message = JSON.parse(init.body ?? '{}') as { id?: number; method: string; params?: { name: string; arguments: Record<string, unknown> } };
    if (message.id === undefined) return new Response(null, { status: 202 });
    if (message.method === 'initialize') return json(200, { jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2025-11-25', capabilities: {}, serverInfo: { name: 'world' } } });
    const tool = tools[message.params!.name]!;
    const reply = tool(message.params!.arguments);
    return json(200, { jsonrpc: '2.0', id: message.id, result: {
      content: [{ type: 'text', text: JSON.stringify(reply.data) }], structuredContent: reply.data, ...(reply.isError && { isError: true }) } });
  };
  return { state, fetch };
}

function stubAuth(mcp: ReturnType<typeof fakeMcp>, refreshed = 'access-2'): WorldCallerAuth & { refreshes: number } {
  let current = 'access-1';
  const auth = {
    refreshes: 0,
    resource: ORIGIN + '/mcp',
    network: { fetch: mcp.fetch, policy: { allow: () => true } },
    auth: async () => 'Bearer ' + current,
    // 'still-bad' 는 서버가 받지 않는 토큰이다(갱신해도 다시 401).
    refreshAuth: async () => { auth.refreshes++; current = refreshed; if (refreshed !== 'still-bad') mcp.state.valid.add(refreshed); return 'Bearer ' + refreshed; },
  };
  return auth;
}

describe('worldCaller(World /mcp 전송)', () => {
  test('도구 결과의 오류 코드(creator_required 등)를 지우지 않고 그대로 읽는다', async () => {
    const mcp = fakeMcp({ submit_world: () => ({ data: { error: 'creator_required', status: 403 }, isError: true }) });
    const call = worldCaller(stubAuth(mcp));
    expect(await call('submit_world', { world: {} })).toEqual({ data: { error: 'creator_required', status: 403 }, isError: true });
  });

  test('401 이면 refresh 를 한 번 하고 같은 요청을 다시 보낸다', async () => {
    const mcp = fakeMcp({ my_submissions: () => ({ data: { submissions: [] } }) });
    const auth = stubAuth(mcp);
    const call = worldCaller(auth);
    await call('my_submissions', {});
    mcp.state.statuses.push(401);
    expect(await call('my_submissions', {})).toEqual({ data: { submissions: [] }, isError: false });
    expect(auth.refreshes).toBe(1);
  });

  test('HTTP 403 은 invite_required, 429 는 rate_limited, refresh 뒤에도 401 이면 login_required', async () => {
    const mcp = fakeMcp({ my_submissions: () => ({ data: { submissions: [] } }) });
    const call = worldCaller(stubAuth(mcp, 'still-bad'));
    mcp.state.statuses.push(403);
    await expect(call('my_submissions', {})).rejects.toMatchObject({ code: 'invite_required' });
    mcp.state.statuses.push(429);
    await expect(call('my_submissions', {})).rejects.toMatchObject({ code: 'rate_limited' });
    mcp.state.valid.clear();
    await expect(call('my_submissions', {})).rejects.toMatchObject({ code: 'login_required' });
  });
});

describe('preview(시험 플레이: studio_create → studio_update → studio_preview_url)', () => {
  function previewServer(overrides: Record<string, (args: Record<string, unknown>) => Reply> = {}) {
    let version = 0;
    return fakeTools({
      studio_create: () => ({ data: { id: 'p1', version: 0, world: null } }),
      studio_update: args => {
        if (args.version !== version) return { data: { error: 'conflict', version, status: 409 }, isError: true };
        version++;
        return { data: { id: 'p1', version } };
      },
      studio_get: () => ({ data: { id: 'p1', version, title: 't', world: null } }),
      studio_preview_url: args => ({ data: { url: `${ORIGIN}/studio/w/${String(args.id)}` } }),
      ...overrides,
    });
  }

  test('초안을 만들고 저장한 뒤 받은 주소를 시스템 브라우저 여는 함수로만 넘긴다', async () => {
    const tools = previewServer();
    const opened: string[] = [];
    const preview = createWorldPreview({ call: tools.call, home, origin: ORIGIN, open: async url => { opened.push(url); } });
    expect(await preview.preview('work-1', world())).toEqual({ ok: true });
    expect(tools.names()).toEqual(['studio_create', 'studio_update', 'studio_preview_url']);
    expect(tools.calls[1]!.args).toEqual({ id: 'p1', version: 0, world: expect.objectContaining({ name: '비 오는 책방' }) });
    expect(opened).toEqual([ORIGIN + '/studio/w/p1']);
    // 두 번째는 같은 초안에 이어 저장한다(새로 만들지 않는다). studio_get 으로 서버 world 를 가져와 엔진 키를 재사용한다(결함 4).
    expect(await preview.preview('work-1', world())).toEqual({ ok: true });
    expect(tools.names().slice(3)).toEqual(['studio_get', 'studio_update', 'studio_preview_url']);
    expect(tools.calls[4]!.args).toMatchObject({ id: 'p1', version: 1 });
    expect(JSON.parse(await readFile(join(home, WORLD_PREVIEWS_FILE), 'utf8'))).toEqual({ [`${ORIGIN}:work-1`]: { id: 'p1', version: 2 } });
  });

  test('409 conflict 면 묻는다(conflict). overwrite 를 고르면 그때 지금 판을 읽어 그 위에 저장한다', async () => {
    const tools = previewServer();
    const opened: string[] = [];
    const preview = createWorldPreview({ call: tools.call, home, origin: ORIGIN, open: async url => { opened.push(url); } });
    await preview.preview('work-1', world());
    // 다른 창이 먼저 저장했다.
    await tools.call('studio_update', { id: 'p1', version: 1, world: world() });
    expect(await preview.preview('work-1', world())).toEqual({ ok: false, code: 'conflict' });
    // 충돌한 뒤 새 판을 읽어 기억하지 않는다(취소하면 다음에도 다시 묻는다).
    expect(tools.names().at(-1)).toBe('studio_update');
    expect(opened).toHaveLength(1);
    expect(await preview.preview('work-1', world(), { overwrite: true })).toEqual({ ok: true });
    expect(tools.names().slice(-3)).toEqual(['studio_get', 'studio_update', 'studio_preview_url']);
    expect(opened).toHaveLength(2);
  });

  test('conflict 뒤 overwrite 없이 재시도하면 여전히 conflict 를 반환한다(remember 없음, 결함 10)', async () => {
    const tools = previewServer();
    const preview = createWorldPreview({ call: tools.call, home, origin: ORIGIN, open: async () => undefined });
    await preview.preview('work-1', world());
    // 다른 창이 먼저 저장했다.
    await tools.call('studio_update', { id: 'p1', version: 1, world: world() });
    expect(await preview.preview('work-1', world())).toEqual({ ok: false, code: 'conflict' });
    // overwrite 없이 한 번 더 시도해도 같은 conflict(remember 가 없어 로컬 version 그대로)
    expect(await preview.preview('work-1', world())).toEqual({ ok: false, code: 'conflict' });
    // 파일에 저장된 version 은 처음 성공한 1 그대로다
    expect(JSON.parse(await readFile(join(home, WORLD_PREVIEWS_FILE), 'utf8'))).toEqual({ [`${ORIGIN}:work-1`]: { id: 'p1', version: 1 } });
  });

  test('서버 초안의 엔진 키를 두 번째 시험 플레이에서 재사용한다(결함 4)', async () => {
    // studio_get 이 돌려주는 world 에 고정 엔진 키를 심어 두 번째 preview 에서 재사용되는지 본다.
    // 엔진 키는 ENGINE_KEY_PATTERN: ep = /^e\d{1,3}$/, npc = /^n\d{1,3}$/ 형식이어야 한다.
    const prevEngineWorld = { ...world(), flow: { keys: { ep: { rain: 'e1' }, npc: { seoha: 'n1' } } } };
    const tools = fakeTools({
      studio_create: () => ({ data: { id: 'p1', version: 0, world: null } }),
      studio_update: () => ({ data: { id: 'p1', version: 1 } }),
      studio_get: () => ({ data: { id: 'p1', version: 1, title: 't', world: prevEngineWorld } }),
      studio_preview_url: args => ({ data: { url: `${ORIGIN}/studio/w/${String(args.id)}` } }),
    });
    const preview = createWorldPreview({ call: tools.call, home, origin: ORIGIN, open: async () => undefined });
    await preview.preview('work-1', world());
    await preview.preview('work-1', world());
    // 두 번째 studio_update 에서 보낸 world 에 서버 초안의 엔진 키가 그대로 들어 있어야 한다.
    const secondUpdate = tools.calls.filter(c => c.name === 'studio_update')[1];
    expect((secondUpdate?.args.world as World)?.flow).toMatchObject({
      keys: { ep: { rain: 'e1' }, npc: { seoha: 'n1' } },
    });
  });

  test('World 출처 밖 주소는 열지 않는다', async () => {
    const tools = previewServer({ studio_preview_url: () => ({ data: { url: 'https://evil.example/steal' } }) });
    const opened: string[] = [];
    const preview = createWorldPreview({ call: tools.call, home, origin: ORIGIN, open: async url => { opened.push(url); } });
    expect(await preview.preview('work-1', world())).toEqual({ ok: false, code: 'unavailable' });
    expect(opened).toEqual([]);
  });

  test('검사에서 틀린 세계는 초안을 만들지 않는다', async () => {
    const tools = previewServer();
    const preview = createWorldPreview({ call: tools.call, home, origin: ORIGIN, open: async () => undefined });
    expect(await preview.preview('work-1', world({ npcs: [] }))).toMatchObject({ ok: false, code: 'invalid_world' });
    expect(tools.calls).toEqual([]);
  });

  test('preview: IPC 로 렌더러에 가는 값에는 토큰이 0 개다(로그인 상태·결과 코드뿐)', async () => {
    const storage: SafeStorageProvider = {
      isEncryptionAvailable: () => true,
      encryptString: plain => Buffer.from([...Buffer.from(plain)].map(byte => byte ^ 0x5a)),
      decryptString: buf => Buffer.from([...buf].map(byte => byte ^ 0x5a)).toString(),
    };
    await writeFile(join(home, WORLD_AUTH_FILE), storage.encryptString(JSON.stringify({
      accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: Date.now() + 3_600_000, clientId: 'c1', tokenEndpoint: ORIGIN + '/oauth/token', resource: ORIGIN + '/mcp',
    })));
    let version = 0;
    const mcp = fakeMcp({
      studio_create: () => ({ data: { id: 'p1', version: 0, world: null } }),
      studio_update: () => ({ data: { id: 'p1', version: ++version } }),
      studio_preview_url: () => ({ data: { url: ORIGIN + '/studio/w/p1' } }),
      create_world: args => ({ data: { ok: true, world: args.world } }),
      submit_world: args => ({ data: { ok: true, submission: { id: 1, name: (args.world as World).name, status: 'approved', at: new Date().toISOString() } } }),
      my_submissions: () => ({ data: { submissions: [] } }),
    });
    const opened: string[] = [];
    const studioWorld = createStudioWorld({ origin: ORIGIN, home, storage, pinned: () => { throw new Error('https only'); }, loopbackFetch: mcp.fetch,
      openUrl: async url => { opened.push(url); } });
    const handlers = new Map<string, (event: unknown, cmd: unknown) => unknown>();
    const off = registerStudioWorldIpc({ handle: (channel, fn) => handlers.set(channel, fn), removeHandler: channel => handlers.delete(channel) },
      studioWorld, event => event === 'trusted');
    const invoke = (cmd: unknown) => handlers.get(STUDIO_WORLD_CHANNEL)!('trusted', cmd);
    const results = [
      await invoke({ type: 'status' }),
      await invoke({ type: 'preview', workId: 'work-1', world: world() }),
      await invoke({ type: 'submit', world: world() }),
      await invoke({ type: 'submissions' }),
    ];
    expect(results[0]).toEqual({ configured: true, signedIn: true });
    expect(results[1]).toEqual({ ok: true });
    expect(results[2]).toMatchObject({ ok: true, submission: { id: 1 } });
    const wire = JSON.stringify(results);
    expect(wire).not.toMatch(/access-1|refresh-1|Bearer/);
    expect(opened).toEqual([ORIGIN + '/studio/w/p1']);
    // 믿지 못할 보낸 쪽(다른 프레임)은 거절한다.
    await expect(handlers.get(STUDIO_WORLD_CHANNEL)!('other', { type: 'status' })).rejects.toThrow();
    off();
    expect(handlers.size).toBe(0);
  });

  test('preview: World 주소가 설정되지 않았으면 모든 명령이 not_configured 다', async () => {
    const studioWorld = createStudioWorld({ origin: null, home, storage: { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' },
      pinned: () => { throw new Error('unused'); }, openUrl: async () => undefined });
    expect(await studioWorld.handle({ type: 'status' })).toEqual({ configured: false, signedIn: false });
    expect(await studioWorld.handle({ type: 'preview', workId: 'w', world: world() })).toEqual({ ok: false, code: 'not_configured' });
    expect(await studioWorld.handle({ type: 'sign-in' })).toEqual({ ok: false, code: 'not_configured' });
  });
});

describe('렌더러 연결(preload·plugin-wire)', () => {
  test('두 프리로드(본 앱·Studio 단독)가 같은 채널 이름으로 window.studioWorld 를 연다', async () => {
    // 본 앱 프리로드는 Studio 단독 체크아웃(공개 리포)에 없다. Studio 단독 프리로드는 늘 있어야 한다.
    const files = ['../preload/index.ts', '../preload/studio.ts'].filter(file => existsSync(join(import.meta.dirname, file)));
    expect(files).toContain('../preload/studio.ts');
    for (const file of files) {
      const source = await readFile(join(import.meta.dirname, file), 'utf8');
      expect(source, file).toContain(`exposeInMainWorld('studioWorld'`);
      expect(source, file).toContain(`ipcRenderer.invoke('${STUDIO_WORLD_CHANNEL}', cmd)`);
    }
  });

  test('createStudioWorldClient 는 올리기 줄(WorldPublishApi)의 모양이고 명령을 그대로 메인에 넘긴다', async () => {
    const sent: unknown[] = [];
    const client: WorldPublishApi = createStudioWorldClient({ invoke: async cmd => { sent.push(cmd); return { ok: true }; } });
    await client.status();
    await client.signIn();
    await client.cancelSignIn();
    await client.signOut();
    await client.preview('work-1', { name: 'a' }, true);
    await client.submit({ name: 'a' }, false);
    await client.submissions();
    await client.unpublish(3);
    expect(sent).toEqual([
      { type: 'status' }, { type: 'sign-in' }, { type: 'sign-in-cancel' }, { type: 'sign-out' },
      { type: 'preview', workId: 'work-1', world: { name: 'a' }, overwrite: true }, { type: 'submit', world: { name: 'a' }, resend: false },
      { type: 'submissions' }, { type: 'unpublish', id: 3 },
    ]);
  });

  test('렌더러는 프리로드가 window.studioWorld 를 열었을 때만 올리기 연결을 만든다(isStudioWorldWire)', () => {
    expect(isStudioWorldWire({ invoke: async () => ({ ok: true }) })).toBe(true);
    for (const missing of [undefined, null, {}, { invoke: 'app:studio-world' }, 'studioWorld']) expect(isStudioWorldWire(missing)).toBe(false);
  });

  test('시스템 브라우저로는 World 출처 주소만 연다(로그인 동의 화면이 다른 출처를 가리키면 열지 않는다)', async () => {
    const opened: string[] = [];
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
    const fetch = async (raw: string) => {
      const path = new URL(raw).pathname;
      if (path === '/mcp') return json(401, {}, { 'WWW-Authenticate': `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"` });
      if (path === '/.well-known/oauth-protected-resource') return json(200, { resource: ORIGIN + '/mcp', authorization_servers: [ORIGIN] });
      if (path === '/.well-known/oauth-authorization-server') {
        // 동의 화면만 다른 출처. 정책(같은 출처)이 discovery 에서 먼저 막는다.
        return json(200, { issuer: ORIGIN, authorization_endpoint: 'https://evil.example/authorize', token_endpoint: ORIGIN + '/oauth/token',
          registration_endpoint: ORIGIN + '/oauth/register', code_challenge_methods_supported: ['S256'] });
      }
      return json(201, { client_id: 'c' });
    };
    const studioWorld = createStudioWorld({ origin: ORIGIN, home, storage: { isEncryptionAvailable: () => true, encryptString: plain => Buffer.from(plain), decryptString: buf => buf.toString() },
      pinned: () => { throw new Error('https only'); }, loopbackFetch: fetch, openUrl: async url => { opened.push(url); } });
    expect(await studioWorld.handle({ type: 'sign-in' })).toEqual({ ok: false, code: 'unavailable' });
    expect(opened).toEqual([]);
  });
});

describe('리뷰 회귀(World 올리기 연결 1회차)', () => {
  const xor: SafeStorageProvider = {
    isEncryptionAvailable: () => true,
    encryptString: plain => Buffer.from([...Buffer.from(plain)].map(byte => byte ^ 0x5a)),
    decryptString: buf => Buffer.from([...buf].map(byte => byte ^ 0x5a)).toString(),
  };
  async function seedToken(extra: Record<string, unknown> = {}) {
    await writeFile(join(home, WORLD_AUTH_FILE), xor.encryptString(JSON.stringify({
      accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: Date.now() + 3_600_000, clientId: 'c1', tokenEndpoint: ORIGIN + '/oauth/token', resource: ORIGIN + '/mcp', ...extra,
    })));
  }

  test('앞선 로그인 실패(429)가 남아 있어도 submit 응답 유실을 서버 미수신으로 보지 않는다(두 번째 submit_world 0회)', async () => {
    await seedToken();
    const rows: { id: number; world: unknown; at: string }[] = [];
    const dropSubmit = true;
    let submits = 0;
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
    const fetch = async (raw: string, init: { body?: string; headers?: Record<string, string> } = {}) => {
      if (new URL(raw).pathname !== '/mcp') return json(404, {});
      // 로그인 시작(무인증 initialize)은 한도에 걸린다.
      if (!init.headers?.Authorization) return json(429, { error: 'rate_limited' });
      const message = JSON.parse(init.body ?? '{}') as { id?: number; method: string; params?: { name: string; arguments: Record<string, unknown> } };
      if (message.id === undefined) return new Response(null, { status: 202 });
      if (message.method === 'initialize') return json(200, { jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2025-11-25', capabilities: {}, serverInfo: { name: 'w' } } });
      const { name, arguments: args } = message.params!;
      let data: Record<string, unknown>;
      if (name === 'create_world') data = { ok: true, world: args.world };
      else if (name === 'submit_world') {
        submits++;
        rows.push({ id: 40 + rows.length, world: args.world, at: new Date().toISOString() });
        if (dropSubmit) throw new TypeError('fetch failed');
        data = { ok: true, submission: { id: rows.at(-1)!.id, name: 'x', status: 'approved', at: rows.at(-1)!.at } };
      } else if (name === 'my_submissions') {
        data = args.id === undefined
          ? { submissions: rows.map(row => ({ id: row.id, name: 'x', status: 'approved', at: row.at })) }
          : { submission: { ...rows.find(row => row.id === args.id)!, name: 'x', status: 'approved' } };
      } else data = { error: 'unknown' };
      return json(200, { jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data } });
    };
    const studioWorld = createStudioWorld({ origin: ORIGIN, home, storage: xor, pinned: () => { throw new Error('https only'); }, loopbackFetch: fetch, openUrl: async () => undefined });
    expect(await studioWorld.handle({ type: 'sign-in' })).toEqual({ ok: false, code: 'rate_limited' });
    const first = await studioWorld.handle({ type: 'submit', world: world() });
    expect(first).toEqual({ ok: true, submission: expect.objectContaining({ id: 40 }) });
    expect(submits).toBe(1);
    expect(rows).toHaveLength(1);
  });

  test('resend 로 다시 보낸 뒤에는 예전 sent 줄을 닫고, 내린(withdrawn) 줄은 성공으로 보지 않는다', async () => {
    const mine = world();
    const rows: { id: number; status: string; reviewReason?: string; at: string; world: unknown }[] = [];
    let lost = true;
    const tools = fakeTools(okWorld({
      submit_world: args => {
        rows.push({ id: 60 + rows.length, status: 'approved', at: '2026-12-11T00:00:01.000Z', world: args.world });
        return lost ? 'lost' : { data: { ok: true, submission: { id: rows.at(-1)!.id, name: mine.name, status: 'approved', at: rows.at(-1)!.at } } };
      },
      my_submissions: args => args.id === undefined
        ? { data: { submissions: rows.map(({ world: _w, ...row }) => ({ ...row, name: mine.name })) } }
        : { data: { submission: { ...rows.find(row => row.id === args.id)!, name: mine.name } } },
    }).replies);
    // 유실 뒤 대조도 실패(목록에 아직 안 보임)하도록 처음 한 번은 목록을 비운다.
    const call: WorldCall = async (name, args) => {
      if (name === 'my_submissions' && args.id === undefined && rows.length === 1 && lost) return { data: { submissions: [] }, isError: false };
      return tools.call(name, args);
    };
    const publisher = createWorldPublisher({ call, home, now: () => Date.parse('2026-12-11T00:00:00Z') });
    expect(await publisher.submit(mine)).toEqual({ ok: false, code: 'unconfirmed' });
    lost = false;
    expect(await publisher.submit(mine, { resend: true })).toMatchObject({ ok: true });
    const ledger = await readLedger();
    expect(ledger.entries.filter(entry => entry.state === 'sent')).toEqual([]);
    // 둘 다 내린 뒤 같은 세계를 다시 올리면 새로 보낸다(내린 줄을 성공으로 돌려주지 않는다).
    for (const row of rows) Object.assign(row, { status: 'rejected', reviewReason: 'withdrawn' });
    const before = tools.calls.filter(c => c.name === 'submit_world').length;
    expect(await publisher.submit(mine)).toMatchObject({ ok: true });
    expect(tools.calls.filter(c => c.name === 'submit_world').length).toBe(before + 1);
  });
});

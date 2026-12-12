import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { WORLD_FORMAT, WORLD_MAX_BYTES } from '@brnd-corp/altr-world-format';
import {
  approvePlan, checkFs, checkNet, createPlan, createToolGateway, parseManifest,
  type ChatEvent, type ChatRequest, type Connector, type Locale,
} from '@opencharacter/core/studio';
import { createBuiltin, loadBuiltins, localizeBuiltin, type BuiltinPorts } from './builtin.ts';

const signal = new AbortController().signal;
const bundles = await loadBuiltins();
const worldGame = () => bundles.find(b => b.manifest.id === 'world-game')!;

/** 이 시험을 위해 새로 지은 최소 세계. */
function world(name = '등불 아래 찻집') {
  return {
    format: WORLD_FORMAT, name, tagline: '', lang: 'ko', lore: '',
    npcs: [{ id: 'yeon', name: '연', age: 27, persona: '찻집 주인. 손님의 이름을 한 번 들으면 잊지 않는다.', speech: '느린 반말.' }],
    episodes: [{ id: 'tea', name: '첫 잔', cast: ['yeon'], premise: '손님이 문 닫기 직전에 들어온다.', opening: '주전자에서 김이 오른다. 문에 달린 방울이 한 번 울린다.' }],
  };
}
const minor = () => ({ ...world(), npcs: [{ ...world().npcs[0], age: 15 }] });

let packs: string;
beforeEach(async () => {
  packs = await realpath(await mkdtemp(join(tmpdir(), 'world-game-')));
  await mkdir(join(packs, 'tea-house'));
  await writeFile(join(packs, 'tea-house', 'pack.json'), '{}');
});
afterEach(() => rm(packs, { recursive: true, force: true }));

/** 데스크톱 plugin-runs 와 같은 검사: roots.pack 은 작업 중인 팩 하나, 실제 realpath·lstat. */
function setup(ports: BuiltinPorts = {}, locale: Locale = 'ko', pack = join(packs, 'tea-house')) {
  const bundle = localizeBuiltin(worldGame(), locale);
  const plugin = { id: bundle.manifest.id, version: bundle.manifest.version, trust: 'builtin' as const,
    kind: bundle.kind, granted: structuredClone(bundle.manifest.permissions) };
  const builtin = createBuiltin(bundle, ports);
  const approval = vi.fn(async (req: { id: string }) => ({ requestId: req.id, decision: 'approve' as const }));
  const gateway = createToolGateway({
    handlers: builtin.handlers, plugins: () => [plugin], approvals: { request: approval },
    checkFs: (grant, scope, path) => checkFs(grant, scope, path, {
      roots: { refs: join(packs, '.refs'), pack }, realpath: realpathSync, lstat: p => !!lstatSync(p, { throwIfNoEntry: false }),
    }),
    checkNet: (grant, url) => checkNet(grant, url, { resolveHost: async () => ['8.8.8.8'] }),
    entitlements: { has: () => true }, connection: { canRun: () => true }, now: Date.now,
    budget: { deadlineMs: 30_000, maxSteps: 8, maxInputTokens: 200_000, maxRepeat: 3 },
  });
  const plan = approvePlan(createPlan(randomUUID(), bundle.manifest.command, [], builtin.handlers), [], Date.now());
  const ctx = { plugin, plan, runId: plan.runId, connection: 'chatgpt' as const };
  const call = (name: string, input: unknown) => {
    const assigned = gateway.assignStep(ctx, name);
    return gateway.call(assigned, { id: assigned.idempotencyKey, name, input }, signal);
  };
  const run = (text: string) => builtin.run(gateway, ctx, { text }, signal);
  return { bundle, builtin, call, run };
}

const saved = () => join(packs, 'tea-house', 'world', 'world.json');

describe('world-game 내장 플러그인', () => {
  test('loadBuiltins 가 world-game 을 ko·en·ja 스킬과 세 도구로 읽는다', () => {
    const bundle = worldGame();
    expect(parseManifest(bundle.manifest, { origin: 'bundled' }).ok).toBe(true);
    expect(bundle.kind).toBe('skill');
    expect(bundle.manifest.tools.map(t => t.name)).toEqual(['get_world_schema', 'check_world', 'write_world']);
    expect(bundle.manifest.tools.find(t => t.name === 'write_world')?.effect).toBe('write');
    expect(bundle.manifest.permissions.fs).toEqual({ read: [], write: ['pack:world/**'] });
    expect(bundle.manifest.availability).toBeUndefined();
    expect(bundle.manifest.permissions.cost).toBe('subscription');
    for (const locale of ['ko', 'en', 'ja'] as const) {
      const skill = bundle.skills[locale];
      expect(skill.name).toBe('world-game');
      for (const word of ['get_world_schema', 'check_world', 'write_world', WORLD_FORMAT, 'general', 'adult', '19', '24', '```json']) expect(skill.body).toContain(word);
    }
    expect(localizeBuiltin(bundle, 'en').manifest.command).toBe('/world-game');
  });

  test('get_world_schema 는 형식 이름·크기 상한·칸 상한을 돌려준다', async () => {
    const { builtin } = setup();
    const result = await builtin.handlers.get('get_world_schema')!.run({}, signal);
    const schema = JSON.parse(result.content);
    expect(result.isError).toBeFalsy();
    expect(schema).toMatchObject({ format: WORLD_FORMAT, maxBytes: WORLD_MAX_BYTES, tiers: ['teen', 'general', 'adult'] });
    expect(schema.limits.npcs).toBeDefined();
    expect(schema.flowLimits).toBeDefined();
    expect(schema.playLimits).toBeDefined();
    const example = await builtin.handlers.get('check_world')!.run({ world: schema.example }, signal);
    expect(example.isError).toBeFalsy();
  });

  test('check_world 는 오류를 path·code·message 로 돌려주고 통과 문서는 바이트 수를 알린다', async () => {
    const { builtin } = setup();
    const check = builtin.handlers.get('check_world')!;
    const bad = await check.run({ world: JSON.stringify(minor()) }, signal);
    expect(bad.isError).toBe(true);
    expect(JSON.parse(bad.content)).toMatchObject({ ok: false, errors: [{ path: 'npcs[0].age', code: expect.any(String), message: expect.any(String) }] });
    const good = await check.run({ world: world() }, signal);
    expect(good.isError).toBeFalsy();
    expect(JSON.parse(good.content)).toMatchObject({ ok: true, bytes: expect.any(Number) });
    await expect(check.run({ world: '' }, signal)).rejects.toThrow();
  });

  test('write_world 는 오류 문서를 한 번도 저장하지 않고 통과 문서만 팩의 world/world.json 에 쓴다', async () => {
    const { call } = setup({ worldPack: true });
    await expect(readdir(join(packs, 'tea-house'))).resolves.toEqual(['pack.json']);
    const bad = await call('write_world', { world: JSON.stringify(minor()) });
    expect(bad).toMatchObject({ isError: true });
    expect(JSON.parse(bad.content)).toMatchObject({ ok: false });
    await expect(readdir(join(packs, 'tea-house'))).resolves.toEqual(['pack.json']);

    const good = await call('write_world', { world: JSON.stringify(world()) });
    expect(good).toMatchObject({ isError: false });
    const written = JSON.parse(await readFile(saved(), 'utf8'));
    expect(written).toMatchObject({ format: WORLD_FORMAT, name: '등불 아래 찻집', npcs: [{ id: 'yeon', age: 27 }] });
    expect(await readdir(join(packs, 'tea-house', 'world'))).toEqual(['world.json']);

    const again = await call('write_world', { world: JSON.stringify(minor()) });
    expect(again).toMatchObject({ isError: true });
    expect(JSON.parse(await readFile(saved(), 'utf8'))).toEqual(written);
  });

  test('write_world 는 저장된 문서의 엔진 키를 바꾸는 새 문서를 거절한다', async () => {
    const { call } = setup({ worldPack: true });
    const keyed = { ...world(), flow: { keys: { ep: { tea: 'e1' }, npc: { yeon: 'n1' } } } };
    await mkdir(join(packs, 'tea-house', 'world'));
    await writeFile(saved(), JSON.stringify(keyed));
    const moved = { ...world('바뀐 이름'), flow: { keys: { ep: { tea: 'e2' }, npc: { yeon: 'n1' } } } };
    const result = await call('write_world', { world: moved });
    expect(result).toMatchObject({ isError: true });
    expect(JSON.parse(await readFile(saved(), 'utf8'))).toEqual(keyed);
  });

  test('작업 중인 팩이 없으면 write_world 를 두지 않고, 팩 폴더가 없으면 만들지 않는다', async () => {
    expect(setup().builtin.handlers.has('write_world')).toBe(false);
    expect(setup().builtin.handlers.has('check_world')).toBe(true);
    const { call } = setup({ worldPack: true }, 'ko', join(packs, 'missing-pack'));
    const result = await call('write_world', { world: world() });
    expect(result).toMatchObject({ isError: true });
    await expect(readdir(join(packs, 'missing-pack'))).rejects.toThrow();
  });

  test('world.json 이 팩 밖을 가리키는 링크면 따라가지 않고 거절한다', async () => {
    const outside = join(packs, 'outside.json');
    await writeFile(outside, '{"keep":true}');
    await mkdir(join(packs, 'tea-house', 'world'));
    await symlink(outside, saved());
    const result = await setup({ worldPack: true }).call('write_world', { world: world() });
    expect(result).toMatchObject({ isError: true });
    expect(await readFile(outside, 'utf8')).toBe('{"keep":true}');
  });

  test('저장본을 읽을 수 없으면 엔진 키를 잃지 않게 덮어쓰지 않는다', async () => {
    await mkdir(join(packs, 'tea-house', 'world'));
    await writeFile(saved(), '{"flow":');
    const result = await setup({ worldPack: true }).call('write_world', { world: world() });
    expect(result).toMatchObject({ isError: true });
    expect(JSON.parse(result.content)).toMatchObject({ ok: false, errors: [{ path: 'world/world.json', code: 'stored_unreadable', message: expect.stringContaining('옮긴') }] });
    expect(await readFile(saved(), 'utf8')).toBe('{"flow":');
  });

  test('지난 저장이 남긴 임시 파일은 world 폴더 안 일반 파일만 치운다', async () => {
    const dir = join(packs, 'tea-house', 'world');
    const stale = '.world-' + randomUUID() + '.json';
    const linked = '.world-' + randomUUID() + '.json';
    const outside = join(packs, 'outside.json');
    await mkdir(dir);
    await writeFile(join(dir, stale), 'half');
    await writeFile(outside, 'keep');
    await symlink(outside, join(dir, linked));
    await setup({ worldPack: true }).call('write_world', { world: world() });
    expect((await readdir(dir)).sort()).toEqual([linked, 'world.json'].sort());
    expect(await readFile(outside, 'utf8')).toBe('keep');
  });

  test('pack 루트가 작품 하나가 아니면(서재 전체 등) 쓰지 않는다', async () => {
    const { call } = setup({ worldPack: true }, 'ko', packs);
    const result = await call('write_world', { world: world() });
    expect(result).toMatchObject({ isError: true });
    await expect(readdir(join(packs, 'world'))).rejects.toThrow();
  });

  test('연결 모델이 도구로 검사하고 고쳐 저장한다', async () => {
    const requests: ChatRequest[] = [];
    const turns: ChatEvent[][] = [
      [{ type: 'tool_call', id: 'c1', name: 'get_world_schema', input: {} }, { type: 'done' }],
      [{ type: 'tool_call', id: 'c2', name: 'write_world', input: { world: JSON.stringify(minor()) } }, { type: 'done' }],
      [{ type: 'tool_call', id: 'c3', name: 'write_world', input: { world: JSON.stringify(world()) } }, { type: 'done' }],
      [{ type: 'text', delta: '저장했습니다.' }, { type: 'done' }],
    ];
    const connector: Connector = { id: 'chatgpt', async *stream(request) {
      requests.push(structuredClone(request));
      yield* turns[requests.length - 1] ?? [];
    } };
    const { run } = setup({ model: 'model', pluginConnector: () => connector, worldPack: true });
    const result = await run('찻집 세계를 만들어 줘');
    expect(result).toMatchObject({ status: 'ok', content: '저장했습니다.' });
    expect(requests[0]?.system).toContain('write_world');
    expect(requests[0]?.tools?.map(t => t.name).sort()).toEqual(['check_world', 'get_world_schema', 'write_world']);
    const replies = requests.at(-1)?.messages.filter(m => m.role === 'tool');
    expect(replies?.map(m => m.isError)).toEqual([false, true, false]);
    expect(JSON.parse(await readFile(saved(), 'utf8'))).toMatchObject({ name: '등불 아래 찻집' });
  });
});

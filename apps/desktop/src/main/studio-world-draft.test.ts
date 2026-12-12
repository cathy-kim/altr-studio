import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import type { World } from '@brnd-corp/altr-world-format';
import { scaffoldPack } from '@opencharacter/node/studio';
import { WorldExportError, exportWorld, loadWorldDraft, saveWorldDraft } from './studio-world-export.ts';

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });

async function packHome() {
  const home = await mkdtemp(join(tmpdir(), 'oc-world-draft-'));
  dirs.push(home);
  const dir = join(home, 'packs', 'pack-w');
  await scaffoldPack(dir, { id: 'pack-w', name: 'World draft test', kind: 'story' });
  return { home, dir };
}

const episode = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id + ' 밤', cast: ['seoha'], premise: '손님이 비를 피해 들어온다.', opening: '빗소리가 처마를 두드린다.', ...extra });
function world(extra: Partial<World> = {}): World {
  return {
    format: 'segye.world/1', name: '비 오는 책방', tagline: '', lang: 'ko', lore: '',
    npcs: [{ id: 'seoha', name: '서하', age: 30, persona: '책방 주인. 비가 오면 손님을 오래 붙잡아 둔다.', speech: '짧은 존댓말.' }],
    episodes: [episode('rain')],
    ...extra,
  } as World;
}
const draftPath = (dir: string) => join(dir, 'world', 'world.json');
const read = async (dir: string) => JSON.parse(await readFile(draftPath(dir), 'utf8')) as World;

test('초안이 없으면 world 없이 돌려준다', async () => {
  const { dir } = await packHome();
  expect(await loadWorldDraft(dir)).toEqual({});
});

test('저장한 초안을 다시 읽으면 등급까지 그대로 돌아온다(앱을 다시 켜도 고친 값이 남는다)', async () => {
  const { dir } = await packHome();
  const saved = await saveWorldDraft(dir, world({ name: '고친 책방', tier: 'general' }));
  expect(saved.ok).toBe(true);
  const loaded = await loadWorldDraft(dir);
  expect((loaded.world as World).name).toBe('고친 책방');
  expect((loaded.world as World).tier).toBe('general');
});

test('등급을 고르지 않은 문서도 저장하지만 등급을 채워 넣지 않는다', async () => {
  const { dir } = await packHome();
  expect((await saveWorldDraft(dir, world())).ok).toBe(true);
  expect((await read(dir)).tier).toBeUndefined();
});

test('검사 오류가 있는 문서는 저장하지 않고 오류 칸을 돌려준다(저장본은 그대로)', async () => {
  const { dir } = await packHome();
  await saveWorldDraft(dir, world({ name: '처음 이름' }));
  const result = await saveWorldDraft(dir, world({ name: '' }));
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.errors.map(error => error.path)).toContain('name');
  expect((await read(dir)).name).toBe('처음 이름');
});

test('저장본을 prev 로 엔진 키를 잇는다: 저장 뒤 화면 문서에 키가 없어도 내보내기가 같은 판정을 낸다', async () => {
  const { dir } = await packHome();
  const first = await saveWorldDraft(dir, world({ episodes: [episode('rain'), episode('dawn', { requires: { all: [{ ep: 'rain' }] } })] as World['episodes'] }));
  expect(first.ok).toBe(true);
  // 두 번째 에피소드를 지우고 저장해도 키 고정 규칙 안이면 통과하고, 그 문서로 내보내기도 통과한다.
  const next = world({ tier: 'teen' });
  const second = await saveWorldDraft(dir, next);
  expect(second.ok).toBe(true);
  const out = await exportWorld(dir, 'pack-w', next, async () => { throw new Error('unused'); });
  expect(out.name).toBe('pack-w.world.json');
});

test('읽을 수 없는 저장본은 덮어쓰지 않는다(엔진 키를 잃지 않게)', async () => {
  const { dir } = await packHome();
  await mkdir(join(dir, 'world'), { recursive: true });
  await writeFile(draftPath(dir), '{ not json');
  const result = await saveWorldDraft(dir, world());
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.errors[0]?.code).toBe('bad_json');
  expect(await readFile(draftPath(dir), 'utf8')).toBe('{ not json');
  await expect(loadWorldDraft(dir)).rejects.toBeInstanceOf(WorldExportError);
});

test('창 클라이언트는 IPC 로 초안을 저장하고 다시 읽는다', async () => {
  const { home } = await packHome();
  const { registerPluginIpc, createDesktopServices } = await import('./plugins-ipc.ts');
  const { createPluginClient } = await import('../plugin-wire.ts');
  type Handler = (event: unknown, cmd: unknown) => unknown;
  let handler!: Handler;
  const api = { onEvent: () => () => {}, author: {}, editor: { bundle: async () => new Uint8Array(), save: async () => undefined, assets: async () => [] } };
  registerPluginIpc({ handle: (_channel: string, fn: Handler) => { handler = fn; }, removeHandler: () => undefined } as never,
    api as never, createDesktopServices(home, async () => null), () => true, () => undefined);
  const editor = createPluginClient(async cmd => handler({}, cmd), () => () => {}).pluginApi.editor!;
  expect(await editor.worldDraft!('pack-w')).toEqual({});
  expect((await editor.saveWorldDraft!('pack-w', world({ tier: 'adult' }))).ok).toBe(true);
  expect(((await editor.worldDraft!('pack-w')).world as World).tier).toBe('adult');
});

test('Studio 작업 편집기는 작가 권한을 본 뒤 초안을 읽고 쓴다', async () => {
  const { home } = await packHome();
  const { withStudioWorkspace } = await import('./studio-workspace.ts');
  const { createStudioSnapshots } = await import('./studio-snapshots.ts');
  const checked: string[] = [];
  const editor = { bundle: async () => new Uint8Array(), save: async () => undefined, assets: async () => [] };
  const workspace = withStudioWorkspace(editor as never, { home, snapshots: createStudioSnapshots(home),
    readPack: async () => null, check: async (id, operation) => { checked.push(`${id}:${operation}`); } });
  await workspace.saveWorldDraft('pack-w', world());
  await workspace.worldDraft('pack-w');
  expect(checked).toEqual(['pack-w:edit', 'pack-w:edit']);
});

test('world 폴더가 링크면 쓰지 않고 칸 오류로 돌려준다', async () => {
  const { home, dir } = await packHome();
  const outside = join(home, 'outside');
  await mkdir(outside);
  await symlink(outside, join(dir, 'world'));
  const result = await saveWorldDraft(dir, world());
  expect(result).toEqual({ ok: false, errors: [{ path: 'world/world.json', code: 'bad_draft_path', message: '' }] });
});

test('보기 역할로 공유받은 작품은 초안을 쓰지 않는다', async () => {
  const { withWorkShare } = await import('./studio-share.ts');
  const saveWorldDraft = vi.fn(async (_id: string, _world: unknown) => ({ ok: true as const, world: {} }));
  const editor = { bundle: async () => new Uint8Array(), save: async () => undefined, assets: async () => [], saveWorldDraft };
  const share = { readOnly: async (id: string) => id === 'viewed' ? 'view only' : undefined, afterSave: async () => undefined };
  const wrapped = withWorkShare(editor as never, share as never) as typeof editor;
  await expect(wrapped.saveWorldDraft('viewed', world())).rejects.toThrow('view only');
  expect(saveWorldDraft).not.toHaveBeenCalled();
  await wrapped.saveWorldDraft('mine', world());
  expect(saveWorldDraft).toHaveBeenCalledOnce();
});

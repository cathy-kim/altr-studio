import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { validateWorld, type World } from '@brnd-corp/altr-world-format';
import { loadPack } from '@opencharacter/core/studio';
import { nodePackFs, scaffoldPack } from '@opencharacter/node/studio';
import { createStudioExport } from './studio-export.ts';
import { WORLD_DRAFT_MAX_BYTES, WorldExportError, exportWorld, worldJsonBytes } from './studio-world-export.ts';

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });

/** studio-export 가 넘기는 것과 같은 팩 읽기. */
const reader = (dir: string) => async () => {
  const loaded = await loadPack(nodePackFs(), dir);
  if (!loaded.ok) throw new Error('fixture pack did not load');
  return loaded.pack;
};
const unread = async () => { throw new Error('the pack should not be read'); };

async function packHome() {
  const home = await mkdtemp(join(tmpdir(), 'oc-world-export-'));
  dirs.push(home);
  const dir = join(home, 'packs', 'pack-w');
  await scaffoldPack(dir, { id: 'pack-w', name: 'World export test', kind: 'story' });
  return { home, dir };
}

function world(extra: Partial<World> = {}): World {
  return {
    format: 'segye.world/1', name: '비 오는 책방', tagline: '', lang: 'ko', lore: '',
    npcs: [{ id: 'seoha', name: '서하', age: 30, persona: '책방 주인. 비가 오면 손님을 오래 붙잡아 둔다.', speech: '짧은 존댓말.' }],
    episodes: [{ id: 'rain', name: '비 오는 밤', cast: ['seoha'], premise: '손님이 비를 피해 들어온다.', opening: '빗소리가 처마를 두드린다.' }],
    ...extra,
  };
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
async function refusal(run: () => unknown): Promise<WorldExportError> {
  try { await run(); } catch (error) { if (error instanceof WorldExportError) return error; throw error; }
  throw new Error('expected a WorldExportError');
}

test('등급을 고른 정상 문서는 검사를 통과한 정규화 문서를 UTF-8 JSON 바이트로 낸다', () => {
  const bytes = worldJsonBytes(world({ tier: 'teen', name: '  비 오는 책방  ' }));
  const parsed = JSON.parse(text(bytes)) as World;
  const checked = validateWorld(parsed);
  expect(checked.ok).toBe(true);
  expect(parsed.name).toBe('비 오는 책방');
  expect(parsed.tier).toBe('teen');
  if (checked.ok) expect(bytes.byteLength).toBe(checked.bytes);
});

test('등급을 고르지 않은 문서는 바이트를 내지 않고 tier_required 로 거절한다', async () => {
  const error = await refusal(() => worldJsonBytes(world()));
  expect(error.code).toBe('tier_required');
  expect(error.errors).toEqual([expect.objectContaining({ path: 'tier', code: 'tier_required' })]);
});

test('거절 문구는 언어와 상관없는 코드만 담고, 화면이 번역을 고르도록 끝에 world_ 오류 꼬리를 붙인다', async () => {
  const tier = await refusal(() => worldJsonBytes(world()));
  expect(tier.message).toBe('tier: tier_required [world_tier_required]');
  const invalid = await refusal(() => worldJsonBytes(world({ tier: 'teen', name: '' })));
  expect(invalid.message).toMatch(/ \[world_invalid\]$/);
  expect(invalid.message).not.toMatch(/[가-힣]/);
});

test('검사 오류가 있는 문서는 등급을 골라도 바이트를 내지 않고 오류 칸을 돌려준다', async () => {
  const bad = world({ tier: 'adult' });
  bad.npcs[0]!.age = 17;
  bad.lore = 'https://example.com 에서 더 보기';
  const error = await refusal(() => worldJsonBytes(bad));
  expect(error.code).toBe('invalid');
  const paths = error.errors.map(item => `${item.path}:${item.code}`);
  expect(paths).toContain('lore:url');
  expect(paths.some(item => item.startsWith('npcs[0].age:'))).toBe(true);
});

test('문서가 객체가 아니면 바이트를 내지 않는다', async () => {
  expect((await refusal(() => worldJsonBytes('nope'))).code).toBe('invalid');
  expect((await refusal(() => worldJsonBytes(null))).code).toBe('invalid');
});

test('화면이 보낸 문서가 있으면 그것을 검사해 <id>.world.json 으로 낸다', async () => {
  const { dir } = await packHome();
  const out = await exportWorld(dir, 'pack-w', world({ tier: 'general' }), unread);
  expect(out.format).toBe('world');
  expect(out.name).toBe('pack-w.world.json');
  expect((JSON.parse(text(out.bytes)) as World).tier).toBe('general');
});

test('보낸 문서가 없으면 팩의 world/world.json 초안을 쓴다', async () => {
  const { dir } = await packHome();
  await mkdir(join(dir, 'world'), { recursive: true });
  await writeFile(join(dir, 'world', 'world.json'), JSON.stringify(world({ tier: 'teen', name: '초안 세계' })));
  const out = await exportWorld(dir, 'pack-w', undefined, unread);
  expect((JSON.parse(text(out.bytes)) as World).name).toBe('초안 세계');
});

test('초안이 올바른 JSON 이 아니면 bad_json 으로 거절한다', async () => {
  const { dir } = await packHome();
  await mkdir(join(dir, 'world'), { recursive: true });
  await writeFile(join(dir, 'world', 'world.json'), '{ not json');
  const error = await refusal(() => exportWorld(dir, 'pack-w', undefined, unread));
  expect(error.code).toBe('invalid');
  expect(error.errors[0]?.code).toBe('bad_json');
});

test('상한보다 큰 초안은 읽지 않고 too_large 로 거절한다(화면 문서가 있으면 그 문서로 내보낸다)', async () => {
  const { dir } = await packHome();
  await mkdir(join(dir, 'world'), { recursive: true });
  await writeFile(join(dir, 'world', 'world.json'), ' '.repeat(WORLD_DRAFT_MAX_BYTES + 1));
  const error = await refusal(() => exportWorld(dir, 'pack-w', undefined, unread));
  expect(error.code).toBe('invalid');
  expect(error.errors[0]?.code).toBe('too_large');
  const out = await exportWorld(dir, 'pack-w', world({ tier: 'teen' }), unread);
  expect(out.name).toBe('pack-w.world.json');
});

test('초안도 없으면 팩을 변환하지만 변환기가 채운 등급은 고른 것으로 보지 않는다', async () => {
  const { dir } = await packHome();
  const error = await refusal(() => exportWorld(dir, 'pack-w', undefined, reader(dir)));
  expect(error.code).toBe('tier_required');
});

test('createStudioExport 의 world 형식은 화면 문서를 받아 같은 검사를 거친다', async () => {
  const { home } = await packHome();
  const exporter = createStudioExport(home, async () => new Uint8Array());
  const out = await exporter.exportFile('pack-w', 'world', world({ tier: 'teen' }));
  expect(out.name).toBe('pack-w.world.json');
  expect((await refusal(() => exporter.exportFile('pack-w', 'world', world()))).code).toBe('tier_required');
});

test('createStudioExport 의 world 형식도 팩 id 를 먼저 검사한다', async () => {
  const { home } = await packHome();
  const exporter = createStudioExport(home, async () => new Uint8Array());
  await expect(exporter.exportFile('../escape', 'world', world({ tier: 'teen' }))).rejects.toThrow();
});

test('창 클라이언트의 world 내보내기는 고친 문서를 IPC 로 main 까지 넘기고 main 이 다시 검사한다', async () => {
  const { home } = await packHome();
  const { registerPluginIpc, createDesktopServices } = await import('./plugins-ipc.ts');
  const { createPluginClient } = await import('../plugin-wire.ts');
  type Handler = (event: unknown, cmd: unknown) => unknown;
  let handler!: Handler;
  const api = { onEvent: () => () => {}, author: {}, editor: { bundle: async () => new Uint8Array(), save: async () => undefined, assets: async () => [] } };
  registerPluginIpc({ handle: (_channel: string, fn: Handler) => { handler = fn; }, removeHandler: () => undefined } as never,
    api as never, createDesktopServices(home, async () => null), () => true, () => undefined);
  const client = createPluginClient(async cmd => handler({}, cmd), () => () => {});
  const out = await client.pluginApi.editor!.exportFile!('pack-w', 'world', world({ tier: 'adult' }));
  expect(out.name).toBe('pack-w.world.json');
  expect((JSON.parse(text(out.bytes)) as World).tier).toBe('adult');
  await expect(client.pluginApi.editor!.exportFile!('pack-w', 'world', world())).rejects.toThrow(/tier/);
});

test('Studio 작업 편집기(본 앱·단독 앱 공통)는 작가 권한을 본 뒤 world 문서를 내보내기에 넘긴다', async () => {
  const { home } = await packHome();
  const { withStudioWorkspace } = await import('./studio-workspace.ts');
  const { createStudioSnapshots } = await import('./studio-snapshots.ts');
  const checked: string[] = [];
  const editor = { bundle: async () => new Uint8Array(), save: async () => undefined, assets: async () => [] };
  const workspace = withStudioWorkspace(editor as never, { home, snapshots: createStudioSnapshots(home),
    readPack: async () => null, check: async (id, operation) => { checked.push(`${id}:${operation}`); } });
  const out = await workspace.exportFile('pack-w', 'world', world({ tier: 'teen' }));
  expect(out.name).toBe('pack-w.world.json');
  expect(checked).toEqual(['pack-w:edit']);
});

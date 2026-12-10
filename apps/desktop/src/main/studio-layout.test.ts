import { mkdtemp, readdir, readFile, rm, symlink, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { StudioLayout } from '@opencharacter/core/studio';
import { createStudioLayout } from './studio-layout.ts';

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });
async function home() { const dir = await mkdtemp(join(tmpdir(), 'oc-layout-')); dirs.push(dir); return dir; }
const layout: StudioLayout = { nodes: { e1: { x: 40, y: 80 } }, canvas: { cover: { dx: 12, dy: -4 } }, tabs: ['flow', 'canvas', 'preview'], active: 'flow' };

test('저장한 적 없는 작품은 null, 저장한 배치는 다시 열어도 같다', async () => {
  const dir = await home();
  expect(await createStudioLayout(dir).get('pack-a')).toBeNull();
  await createStudioLayout(dir).set('pack-a', layout);
  expect(await createStudioLayout(dir).get('pack-a')).toEqual(layout);
});

test('작업 상태는 팩 폴더 밖 파일에 두고 pack.json 을 건드리지 않는다', async () => {
  const dir = await home();
  await mkdir(join(dir, 'packs', 'pack-a'), { recursive: true });
  await createStudioLayout(dir).set('pack-a', layout);
  expect(await readdir(join(dir, 'packs', 'pack-a'))).toEqual([]);
  expect(JSON.parse(await readFile(join(dir, 'studio-work', 'pack-a.json'), 'utf8'))).toEqual(layout);
});

test('모양이 틀린 배치·잘못된 작품 id 는 거절하고 파일을 쓰지 않는다', async () => {
  const dir = await home();
  const store = createStudioLayout(dir);
  await expect(store.set('pack-a', { ...layout, nodes: { e1: { x: Infinity, y: 0 } } })).rejects.toThrow();
  await expect(store.set('pack-a', { ...layout, signature: 'x' } as StudioLayout)).rejects.toThrow();
  await expect(store.set('../evil', layout)).rejects.toThrow();
  await expect(store.get('../evil')).rejects.toThrow();
  expect(await store.get('pack-a')).toBeNull();
});

test('깨진 작업 상태 파일은 null 로 읽어 화면을 막지 않는다', async () => {
  const dir = await home();
  await mkdir(join(dir, 'studio-work'), { recursive: true });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(join(dir, 'studio-work', 'pack-a.json'), '{broken');
  expect(await createStudioLayout(dir).get('pack-a')).toBeNull();
});

test('링크된 작업 상태 폴더에는 쓰지 않는다', async () => {
  const dir = await home();
  const other = await home();
  await symlink(other, join(dir, 'studio-work'));
  await expect(createStudioLayout(dir).set('pack-a', layout)).rejects.toThrow();
  expect(await readdir(other)).toEqual([]);
});

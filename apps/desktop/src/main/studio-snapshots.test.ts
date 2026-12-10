import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import type { Character, StudioEdit } from '@opencharacter/core/studio';
import { MAX_STUDIO_SNAPSHOTS, createStudioSnapshots } from './studio-snapshots.ts';

const homes: string[] = [];
afterEach(async () => { for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true }); });
async function home() {
  const dir = await mkdtemp(join(tmpdir(), 'oc-snapshots-'));
  homes.push(dir);
  return dir;
}
const character = (greeting: string): Character => ({ id: 'lead', name: 'Lead', persona: 'p', speech: 's', greeting, examples: [] });
const edit = (n: number): StudioEdit => ({ section: 'characters', previous: [character('before ' + n)], value: [character('after ' + n)] });

describe('studio-snapshots', () => {
  test('원격 저장 직전 값(previous)을 작업 상태 폴더에 남기고 최근 것부터 돌려준다', async () => {
    const dir = await home();
    const snapshots = createStudioSnapshots(dir, { now: () => new Date('2026-12-06T10:00:00Z') });
    const id = await snapshots.record('my-story', edit(1));
    await snapshots.record('my-story', { section: 'cover', previous: 'cover.png', value: 'assets/new.png' });
    const list = await snapshots.list('my-story');
    expect(list.map(item => item.section)).toEqual(['cover', 'characters']);
    expect(list[1]).toEqual({ id, at: '2026-12-06T10:00:00.000Z', section: 'characters', value: [character('before 1')] });
    expect(await snapshots.get('my-story', id)).toEqual(list[1]);
    // 팩 폴더가 아니라 작업 상태 폴더에 둔다(pack.json·서명 파일을 건드리지 않는다).
    expect(await readdir(join(dir, 'studio-work', 'snapshots'))).toEqual(['my-story.json']);
    expect(await snapshots.list('other-pack')).toEqual([]);
  });

  test('작품마다 최근 20개만 남긴다(동시에 와도 하나씩 쓴다)', async () => {
    const snapshots = createStudioSnapshots(await home());
    await Promise.all(Array.from({ length: 25 }, (_, n) => snapshots.record('my-story', edit(n))));
    const list = await snapshots.list('my-story');
    expect(MAX_STUDIO_SNAPSHOTS).toBe(20);
    expect(list).toHaveLength(20);
    expect(new Set(list.map(item => item.id)).size).toBe(20);
    expect(list[0]).toMatchObject({ value: [character('before 24')] });
    expect(list[19]).toMatchObject({ value: [character('before 5')] });
  });

  test('discard 는 그 스냅샷만 지운다(저장이 실패한 경우)', async () => {
    const snapshots = createStudioSnapshots(await home());
    const keep = await snapshots.record('my-story', edit(1));
    const drop = await snapshots.record('my-story', edit(2));
    await snapshots.discard('my-story', drop);
    expect((await snapshots.list('my-story')).map(item => item.id)).toEqual([keep]);
  });

  test('깨진 파일은 빈 기록으로 읽고, 팩 id 가 아니면 거절한다', async () => {
    const dir = await home();
    await mkdir(join(dir, 'studio-work', 'snapshots'), { recursive: true });
    await writeFile(join(dir, 'studio-work', 'snapshots', 'my-story.json'), '{not json');
    const snapshots = createStudioSnapshots(dir);
    expect(await snapshots.list('my-story')).toEqual([]);
    await snapshots.record('my-story', edit(1));
    expect(JSON.parse(await readFile(join(dir, 'studio-work', 'snapshots', 'my-story.json'), 'utf8'))).toHaveLength(1);
    await expect(snapshots.record('../escape', edit(1))).rejects.toThrow();
    await expect(snapshots.list('../escape')).rejects.toThrow();
  });
});

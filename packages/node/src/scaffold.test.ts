import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lintPack, loadPack, PLACEHOLDER_MARK, publishIssues } from '@opencharacter/core/studio';
import { beforeEach, describe, expect, test } from 'vitest';
import { nodePackFs } from './files.ts';
import { readPackFolder } from './pack-files.ts';
import { scaffoldPack } from './scaffold.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'occ-new-'));
});

async function check(dir: string) {
  const loaded = await loadPack(nodePackFs(), dir);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.issues));
  const { assets } = await readPackFolder(dir);
  return { pack: loaded.pack, warnings: lintPack(loaded.pack, assets), publish: publishIssues(loaded.pack, assets) };
}

describe('scaffoldPack', () => {
  test('a new character pack loads without errors and warns about the example values', async () => {
    const dir = join(root, 'mail');
    const made = await scaffoldPack(dir, { kind: 'character', name: 'Postman Kim', creator: '하늘' });
    expect(made.id).toBe('postman-kim');
    const { pack, warnings } = await check(dir);
    expect(pack.manifest).toMatchObject({ id: 'postman-kim', kind: 'character', price: 0, license: 'CC-BY-4.0', version: '0.1.0', creator: '하늘', rating: 'all' });
    expect(pack.manifest.recommendedProviders).toEqual(['chatgpt', 'grok', 'claude']);
    expect(warnings.some((w) => w.message.includes(PLACEHOLDER_MARK))).toBe(true);
    expect((await stat(join(dir, 'assets'))).isDirectory()).toBe(true);
    expect(await readFile(join(dir, 'README.md'), 'utf8')).toContain('openip validate');
    expect(await readFile(join(dir, 'lorebook', 'world.yaml'), 'utf8')).toContain('keys');
    await expect(stat(join(dir, 'story', 'episodes.yaml'))).rejects.toThrow();
  });

  test('character.yaml carries a one-line comment for each field', async () => {
    const dir = join(root, 'c');
    await scaffoldPack(dir, { kind: 'character', name: 'Kim' });
    const text = await readFile(join(dir, 'character.yaml'), 'utf8');
    for (const field of ['persona', 'speech', 'greeting', 'examples', 'scenario']) {
      expect(text).toMatch(new RegExp(`# .*\\n${field}:`));
    }
  });

  test('a story pack has episodes.yaml with one variable and two episodes', async () => {
    const dir = join(root, 's');
    await scaffoldPack(dir, { kind: 'story', name: 'Night Shift', creator: 'me' });
    const { pack } = await check(dir);
    expect(pack.story?.variables).toHaveLength(1);
    expect(pack.story?.episodes).toHaveLength(2);
  });

  test('a Korean-only name gets pack-xxxxxx and a warning to change it', async () => {
    const dir = join(root, 'k');
    const made = await scaffoldPack(dir, { kind: 'character', name: '시골 우체국 집배원' });
    expect(made.id).toMatch(/^pack-[a-z0-9]{6}$/);
    expect(made.warnings.join('\n')).toContain(made.id);
    const { pack } = await check(dir);
    expect(pack.manifest.name).toBe('시골 우체국 집배원');
  });

  test('a given id is used; an invalid one is refused', async () => {
    expect((await scaffoldPack(join(root, 'a'), { kind: 'character', name: '김', id: 'postman' })).id).toBe('postman');
    await expect(scaffoldPack(join(root, 'b'), { kind: 'character', name: '김', id: 'Bad Id' })).rejects.toThrow(/id/);
  });

  test('a folder that already has content is refused and left alone', async () => {
    const dir = join(root, 'full');
    await mkdir(dir);
    await writeFile(join(dir, 'notes.txt'), 'mine');
    await expect(scaffoldPack(dir, { kind: 'character', name: 'Kim' })).rejects.toThrow(/비어 있지 않/);
    expect(await readFile(join(dir, 'notes.txt'), 'utf8')).toBe('mine');
    await expect(stat(join(dir, 'pack.json'))).rejects.toThrow();
  });

  test('an existing empty folder is fine', async () => {
    const dir = join(root, 'empty');
    await mkdir(dir);
    await scaffoldPack(dir, { kind: 'character', name: 'Kim' });
    await check(dir);
  });

  test('--rating 19 is made, with a warning that it cannot be published', async () => {
    const dir = join(root, 'adult');
    const made = await scaffoldPack(dir, { kind: 'character', name: 'Night', creator: 'me', rating: '19' });
    expect(made.warnings.join('\n')).toMatch(/게시할 수 없/);
    const { pack, publish } = await check(dir);
    expect(pack.manifest.rating).toBe('19');
    expect(pack.manifest.recommendedProviders).toEqual(['grok']);
    expect(publish.some((i) => i.path === 'rating')).toBe(true);
  });

  test('without --creator the creator is unknown and the warning says so', async () => {
    const made = await scaffoldPack(join(root, 'u'), { kind: 'character', name: 'Kim' });
    expect(made.warnings.join('\n')).toContain('--creator');
  });
});

import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { readPackFolder, sha256Tag } from './pack-files.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'occ-files-'));
  await writeFile(join(dir, 'pack.json'), '{}');
  await writeFile(join(dir, 'character.yaml'), 'id: x\n');
  await writeFile(join(dir, 'README.md'), '# hi');
  await mkdir(join(dir, 'assets'));
  await mkdir(join(dir, 'lorebook'));
  await writeFile(join(dir, 'lorebook', 'world.yaml'), '[]');
});

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 3, 0, 0, 0, 4, 8, 6, 0, 0, 0]);

describe('readPackFolder', () => {
  test('collects files by relative path with / separators', async () => {
    const { input, outside } = await readPackFolder(dir);
    expect(Object.keys(input.files).sort()).toEqual(['README.md', 'character.yaml', 'lorebook/world.yaml', 'pack.json']);
    expect(new TextDecoder().decode(input.files['character.yaml'])).toBe('id: x\n');
    expect(outside).toEqual([]);
  });

  test('reports each file under assets/ with its size and format', async () => {
    await writeFile(join(dir, 'assets', 'cover.png'), PNG);
    await writeFile(join(dir, 'assets', 'x.gif'), 'GIF89a');
    const { assets } = await readPackFolder(dir);
    expect(assets).toEqual([
      { path: 'assets/cover.png', bytes: PNG.length, format: 'png', width: 3, height: 4 },
      { path: 'assets/x.gif', bytes: 6, format: 'other' },
    ]);
  });

  test('skips hidden folders like .git', async () => {
    await mkdir(join(dir, '.git'));
    await writeFile(join(dir, '.git', 'HEAD'), 'ref');
    const { input } = await readPackFolder(dir);
    expect(Object.keys(input.files).some((p) => p.startsWith('.git'))).toBe(false);
  });

  test('a link file inside the pack is an error and is not read', async () => {
    const secret = join(await mkdtemp(join(tmpdir(), 'occ-secret-')), 'secret.png');
    await writeFile(secret, PNG);
    await symlink(secret, join(dir, 'assets', 'cover.png'));
    const { input, assets, outside } = await readPackFolder(dir);
    expect(outside.map((i) => i.file)).toEqual(['assets/cover.png']);
    expect(input.files['assets/cover.png']).toBeUndefined();
    expect(assets).toEqual([]);
  });

  test('a missing folder reads as empty', async () => {
    const { input, assets, outside } = await readPackFolder(join(dir, 'nope'));
    expect(input.files).toEqual({});
    expect(assets).toEqual([]);
    expect(outside).toEqual([]);
  });

  test('sha256Tag is sha256- plus base64', async () => {
    expect(await sha256Tag(new TextEncoder().encode('abc'))).toBe('sha256-ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=');
  });
});

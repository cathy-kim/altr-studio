import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { assetType, assetUrl, audioResponse, resolveAsset } from './asset-protocol.ts';

let home: string;

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'oc-asset-')));
  await mkdir(join(home, 'packs', 'seoha', 'art'), { recursive: true });
  await writeFile(join(home, 'packs', 'seoha', 'cover.png'), 'png');
  await writeFile(join(home, 'packs', 'seoha', 'art', '서하 1.png'), 'png');
  await writeFile(join(home, 'packs', 'seoha', 'pack.json'), '{}');
  await writeFile(join(home, 'auth.json'), '{"secret":true}');
  await mkdir(join(home, 'packs', 'other'), { recursive: true });
  await writeFile(join(home, 'packs', 'other', 'x.png'), 'png');
});
afterEach(() => rm(home, { recursive: true, force: true }));

describe('resolveAsset', () => {
  test('serves exact audio byte ranges for seeking', async () => {
    const path = join(home, 'packs', 'seoha', 'theme.mp3');
    await writeFile(path, '0123456789');
    const response = await audioResponse(path, 'audio/mpeg', 'bytes=4-7');
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe('bytes 4-7/10');
    expect(await response.text()).toBe('4567');
    expect(await (await audioResponse(path, 'audio/mpeg', 'bytes=-3')).text()).toBe('789');
    expect((await audioResponse(path, 'audio/mpeg', 'bytes=20-')).status).toBe(416);
  });
  test('serves an episode CG video inside the pack as video/mp4 with byte ranges', async () => {
    const path = join(home, 'packs', 'seoha', 'cg-1.mp4');
    await writeFile(path, '0123456789');
    expect(resolveAsset(home, 'oc-asset://pack/seoha/cg-1.mp4')).toBe(path);
    expect(assetType(path)).toBe('video/mp4');
    const response = await audioResponse(path, 'video/mp4', 'bytes=0-1');
    expect(response.headers.get('Content-Type')).toBe('video/mp4');
    expect(await response.text()).toBe('01');
  });
  test('serves an image inside the pack', () => {
    expect(resolveAsset(home, 'oc-asset://pack/seoha/cover.png')).toBe(join(home, 'packs', 'seoha', 'cover.png'));
    expect(resolveAsset(home, `oc-asset://pack/seoha/art/${encodeURIComponent('서하 1.png')}`)).toBe(join(home, 'packs', 'seoha', 'art', '서하 1.png'));
  });

  test.each([
    'oc-asset://pack/seoha/../../auth.json',
    'oc-asset://pack/seoha/%2e%2e/%2e%2e/auth.json',
    'oc-asset://pack/seoha/%2E%2E%2F%2E%2E%2Fauth.json',
    'oc-asset://pack/seoha/..%5C..%5Cauth.json',
    'oc-asset://pack/../auth.json',
    'oc-asset://pack/%2e%2e/auth.json',
    'oc-asset://pack//etc/passwd',
    'oc-asset://pack/seoha//etc/passwd',
    'oc-asset://pack/seoha/%2Fetc%2Fpasswd',
    'oc-asset://other/seoha/cover.png',
    'oc-asset://pack/seoha/missing.png',
    'oc-asset://pack/seoha/pack.json',
    'oc-asset://pack/seoha/cover.png%00.png',
    'https://pack/seoha/cover.png',
    'not a url',
  ])('refuses %s', (url) => {
    expect(resolveAsset(home, url)).toBeNull();
  });

  test('refuses a link inside the pack that points outside', async () => {
    await symlink(join(home, 'auth.json'), join(home, 'packs', 'seoha', 'leak.png'));
    expect(resolveAsset(home, 'oc-asset://pack/seoha/leak.png')).toBeNull();
  });

  test('refuses a link into another pack', async () => {
    await symlink(join(home, 'packs', 'other', 'x.png'), join(home, 'packs', 'seoha', 'x.png'));
    expect(resolveAsset(home, 'oc-asset://pack/seoha/x.png')).toBeNull();
  });
});

describe('assetUrl', () => {
  test('makes a url for a file inside packs, and nothing for one outside', () => {
    expect(assetUrl(home, join(home, 'packs', 'seoha', 'cover.png'))).toBe('oc-asset://pack/seoha/cover.png');
    expect(assetUrl(home, join(home, 'auth.json'))).toBeUndefined();
    expect(assetUrl(home, join(home, 'packs', 'seoha'))).toBeUndefined();
  });
});

import { zipSync, type Zippable } from 'fflate';
import { describe, expect, test } from 'vitest';
import { buildOcpack, PACK_INCLUDE, readOcpack, type PackInput } from './ocpack.ts';

const enc = new TextEncoder();
const dec = new TextDecoder();

/** Web Crypto 는 Node 와 브라우저 공통 전역이라 core 테스트에서도 쓴다. */
async function hash(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
  return `sha256-${btoa(String.fromCharCode(...digest))}`;
}

const MANIFEST = {
  id: 'mail', version: '0.1.0', name: '집배원', kind: 'character', creator: '나', rating: 'all', price: 0, license: 'CC-BY-4.0',
  cover: 'assets/cover.png',
};

function source(extra: Record<string, Uint8Array> = {}, manifest: Record<string, unknown> = MANIFEST): PackInput {
  return {
    hash,
    files: {
      'pack.json': enc.encode(JSON.stringify(manifest)),
      'character.yaml': enc.encode('id: mail\nname: 집배원\npersona: p\nspeech: s\ngreeting: g\n'),
      'lorebook/world.yaml': enc.encode('- id: town\n  keys: [우체국]\n  content: c\n'),
      'assets/cover.png': new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
      ...extra,
    },
  };
}

const DATE = new Date(1980, 0, 1);

/** 손으로 묶는 zip. 경로·속성을 마음대로 넣는다. */
function rawZip(files: Record<string, Uint8Array | [Uint8Array, { os?: number; attrs?: number }]>): Uint8Array {
  const zippable: Zippable = {};
  for (const [name, value] of Object.entries(files)) {
    zippable[name] = Array.isArray(value) ? [value[0], { ...value[1], mtime: DATE }] : [value, { mtime: DATE }];
  }
  return zipSync(zippable);
}

/** bytes 안의 모든 from 을 같은 길이의 to 로 바꾼다(지역·중앙 헤더의 이름을 함께 바꾼다). */
function replaceAll(bytes: Uint8Array, from: string, to: string): Uint8Array {
  const a = enc.encode(from);
  const b = enc.encode(to);
  if (a.length !== b.length) throw new Error('same length only');
  const out = bytes.slice();
  for (let i = 0; i + a.length <= out.length; i += 1) {
    if (a.every((v, j) => out[i + j] === v)) out.set(b, i);
  }
  return out;
}

async function rejected(zip: Uint8Array, limits?: { entries: number; bytes: number }): Promise<string[]> {
  const result = await readOcpack(zip, hash, limits);
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.issues.map((i) => i.message);
}

describe('PACK_INCLUDE', () => {
  test('matches pack files and allowed images only', () => {
    for (const p of ['pack.json', 'character.yaml', 'images.yaml', 'story/episodes.yaml', 'lorebook/world.yaml', 'lorebook/a.yml', 'assets/c.png', 'assets/c.jpg', 'assets/c.jpeg', 'assets/c.webp', 'assets/cg-1.mp4']) {
      expect(PACK_INCLUDE.test(p)).toBe(true);
    }
    for (const p of ['README.md', '.DS_Store', 'assets/.DS_Store', 'assets/c.gif', 'assets/c.webm', 'assets/sub/c.mp4', 'assets/sub/c.png', 'story/.hidden.yaml', 'notes.txt', 'x/pack.json']) {
      expect(PACK_INCLUDE.test(p)).toBe(false);
    }
  });
});

describe('buildOcpack', () => {
  test('작은 음원이 여러 개여도 합계가 재수입 한도를 넘으면 내보내기를 거절한다', async () => {
    const track = new Uint8Array(25 * 1024 * 1024);
    const files = Object.fromEntries(['one', 'two', 'three', 'four'].map(name => ['audio/' + name + '.wav', track]));
    const input = { ...source(files), hash: async () => 'sha256-fixture' };
    await expect(buildOcpack(input)).rejects.toThrow(/한도/);
  });
  test('preserves media and hashes its audio in the archive', async () => {
    const media = { bgm: ['assets/theme.ogg'], voice: { mail: 'assets/voice.mp3' } };
    const audio = { 'assets/theme.ogg': enc.encode('OggS'), 'assets/voice.mp3': enc.encode('ID3') };
    const result = await readOcpack((await buildOcpack(source(audio, { ...MANIFEST, media }))).zip, hash);
    expect(result.ok && result.manifest.media).toEqual(media);
    for (const [path, bytes] of Object.entries(audio)) {
      expect(result.ok && result.manifest.files?.[path]).toBe(await hash(bytes));
      expect(result.ok && result.files[path]).toEqual(bytes);
    }
  });
  test('packs and reads back the same files, with files hashes filled in', async () => {
    const input = source();
    const built = await buildOcpack(input);
    expect(built.included).toEqual(['assets/cover.png', 'character.yaml', 'lorebook/world.yaml', 'pack.json']);
    expect(Object.keys(built.manifest.files ?? {})).toEqual(['assets/cover.png', 'character.yaml', 'lorebook/world.yaml']);
    const read = await readOcpack(built.zip, hash);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    for (const path of ['character.yaml', 'lorebook/world.yaml', 'assets/cover.png']) {
      expect(read.files[path]).toEqual(input.files[path]);
    }
    expect(read.manifest.files?.['character.yaml']).toBe(await hash(input.files['character.yaml'] ?? new Uint8Array()));
  });

  test('building twice gives the same bytes', async () => {
    const a = await buildOcpack(source());
    const b = await buildOcpack(source());
    expect(a.zip).toEqual(b.zip);
  });

  test('README.md and .DS_Store are excluded and listed', async () => {
    const built = await buildOcpack(source({ 'README.md': enc.encode('# hi'), '.DS_Store': new Uint8Array([0]), 'assets/.DS_Store': new Uint8Array([0]) }));
    expect(built.excluded).toEqual(['.DS_Store', 'README.md', 'assets/.DS_Store']);
    const read = await readOcpack(built.zip, hash);
    expect(read.ok && Object.keys(read.files).sort()).toEqual(['assets/cover.png', 'character.yaml', 'lorebook/world.yaml', 'pack.json']);
  });

  test('a missing or invalid pack.json throws', async () => {
    const input = source();
    delete input.files['pack.json'];
    await expect(buildOcpack(input)).rejects.toThrow(/pack\.json/);
    await expect(buildOcpack(source({ 'pack.json': enc.encode('{') }))).rejects.toThrow(/pack\.json/);
  });
});

describe('readOcpack rejects malicious archives', () => {
  const pack = enc.encode(JSON.stringify(MANIFEST));
  const character = enc.encode('id: mail\n');

  test('zip slip ../x', async () => {
    expect(await rejected(rawZip({ 'pack.json': pack, '../x.yaml': character }))).not.toEqual([]);
  });

  test('absolute path', async () => {
    expect(await rejected(rawZip({ 'pack.json': pack, '/etc/x.yaml': character }))).not.toEqual([]);
  });

  test('backslash and empty segments', async () => {
    expect(await rejected(rawZip({ 'pack.json': pack, 'lorebook\\x.yaml': character }))).not.toEqual([]);
    expect(await rejected(rawZip({ 'pack.json': pack, 'lorebook//x.yaml': character }))).not.toEqual([]);
  });

  test('the same name twice', async () => {
    const zip = replaceAll(rawZip({ 'pack.json': pack, 'a.yaml': character, 'b.yaml': character }), 'b.yaml', 'a.yaml');
    expect(await rejected(zip)).not.toEqual([]);
  });

  test('names that differ only by case', async () => {
    const zip = rawZip({ 'pack.json': pack, 'a.yaml': character, 'A.yaml': character });
    expect(await rejected(zip)).not.toEqual([]);
  });

  test('a symbolic link entry', async () => {
    const zip = rawZip({ 'pack.json': pack, 'character.yaml': [enc.encode('/etc/passwd'), { os: 3, attrs: 0o120777 * 0x10000 }] });
    expect(await rejected(zip)).not.toEqual([]);
  });

  test('too many entries', async () => {
    const files: Record<string, Uint8Array> = { 'pack.json': pack };
    for (let i = 0; i < 5; i += 1) files[`lorebook/${i}.yaml`] = character;
    expect(await rejected(rawZip(files), { entries: 4, bytes: 1024 * 1024 })).not.toEqual([]);
  });

  test('a compression bomb over the size limit', async () => {
    const zip = rawZip({ 'pack.json': pack, 'assets/bomb.png': new Uint8Array(4 * 1024 * 1024) });
    expect(zip.length).toBeLessThan(64 * 1024);
    expect(await rejected(zip, { entries: 2000, bytes: 1024 * 1024 })).not.toEqual([]);
  });

  test('a central directory that lies about the uncompressed size', async () => {
    const zip = rawZip({ 'pack.json': pack, 'assets/bomb.png': new Uint8Array(4 * 1024 * 1024) });
    // 중앙 디렉터리의 원래 크기(오프셋 24)를 16 으로 속인다.
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    for (let i = zip.length - 22; i >= 0; i -= 1) {
      if (view.getUint32(i, true) === 0x02014b50 && new TextDecoder().decode(zip.subarray(i + 46, i + 46 + 15)) === 'assets/bomb.png') {
        view.setUint32(i + 24, 16, true);
      }
    }
    expect(await rejected(zip, { entries: 2000, bytes: 1024 * 1024 })).not.toEqual([]);
  });

  test('a hash that does not match', async () => {
    const files = { 'character.yaml': 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' };
    expect(await rejected(rawZip({ 'pack.json': enc.encode(JSON.stringify({ ...MANIFEST, files })), 'character.yaml': character }))).not.toEqual([]);
  });

  test('a file that is not listed in files', async () => {
    const files = { 'character.yaml': await hash(character) };
    expect(await rejected(rawZip({ 'pack.json': enc.encode(JSON.stringify({ ...MANIFEST, files })), 'character.yaml': character, 'lorebook/x.yaml': character }))).not.toEqual([]);
  });

  test('a listed file that is missing from the archive', async () => {
    const files = { 'character.yaml': await hash(character), 'lorebook/x.yaml': await hash(character) };
    expect(await rejected(rawZip({ 'pack.json': enc.encode(JSON.stringify({ ...MANIFEST, files })), 'character.yaml': character }))).not.toEqual([]);
  });

  test('not a zip at all', async () => {
    expect(await rejected(enc.encode('hello'))).not.toEqual([]);
  });

  test('no pack.json', async () => {
    expect(await rejected(rawZip({ 'character.yaml': character }))).not.toEqual([]);
  });
});

describe('readOcpack accepts', () => {
  test('a hand-made zip without files', async () => {
    const result = await readOcpack(rawZip({ 'pack.json': enc.encode(JSON.stringify(MANIFEST)), 'character.yaml': enc.encode('id: mail\n'), 'lorebook/': new Uint8Array() }), hash);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.files).sort()).toEqual(['character.yaml', 'pack.json']);
  });

  test('a signed zip, returning the manifest and pack.json without the signature', async () => {
    const signature = { alg: 'ed25519', keyId: 'k1', sig: 'c2ln' };
    const result = await readOcpack(rawZip({ 'pack.json': enc.encode(JSON.stringify({ ...MANIFEST, signature })), 'character.yaml': enc.encode('id: mail\n') }), hash);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.signature).toBeUndefined();
    expect(dec.decode(result.files['pack.json'])).not.toContain('signature');
    expect(JSON.parse(dec.decode(result.files['pack.json']))).toMatchObject({ id: 'mail' });
  });
});

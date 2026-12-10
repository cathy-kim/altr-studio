import { zipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { parsePackJson, readOcpack } from './ocpack.ts';

const enc = new TextEncoder();
const dec = new TextDecoder();

async function hash(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
  return `sha256-${btoa(String.fromCharCode(...digest))}`;
}

const MANIFEST = { id: 'mail', version: '0.1.0', name: 'Mail', kind: 'character', creator: 'me', rating: 'all', price: 0, license: 'CC-BY-4.0' };
const CHARACTER = enc.encode('id: mail\nname: Mail\npersona: p\nspeech: s\ngreeting: g\n');

async function ocpack(manifest: Record<string, unknown>, files: Record<string, Uint8Array> = { 'character.yaml': CHARACTER }): Promise<Uint8Array> {
  const hashes: Record<string, string> = {};
  for (const [path, bytes] of Object.entries(files)) hashes[path] = await hash(bytes);
  return zipSync({ 'pack.json': enc.encode(JSON.stringify({ files: hashes, ...manifest })), ...files });
}

describe('readOcpack', () => {
  test('reads a pack whose files match the hash list, drops the signature and fills market and language', async () => {
    const signature = { alg: 'ed25519', keyId: 'k', sig: 'x' };
    const read = await readOcpack(await ocpack({ ...MANIFEST, signature }), hash);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.manifest).toMatchObject({ id: 'mail', market: 'KR', language: 'ko' });
    expect(read.manifest.signature).toBeUndefined();
    expect(JSON.parse(dec.decode(read.files['pack.json']))).not.toHaveProperty('signature');
    expect(dec.decode(read.files['character.yaml'])).toContain('name: Mail');
  });

  test('reports changed, unlisted and missing files by message key when no translation is set', async () => {
    const zip = await ocpack(MANIFEST);
    const tampered = zipSync({
      'pack.json': (await readEntry(zip, 'pack.json')),
      'character.yaml': enc.encode('changed'),
      'extra.txt': enc.encode('x'),
    });
    const read = await readOcpack(tampered, hash);
    expect(read).toEqual({ ok: false, issues: [
      { file: 'character.yaml', path: '', message: 'hashMismatch' },
      { file: 'extra.txt', path: '', message: 'fileIsMissingFromThePackJsonFilesList' },
    ] });
    const missing = zipSync({ 'pack.json': await readEntry(zip, 'pack.json') });
    expect(await readOcpack(missing, hash)).toEqual({ ok: false, issues: [{ file: 'character.yaml', path: '', message: 'fileIsListedInFilesButMissingFromThe' }] });
  });

  test('a broken archive and a pack that needs shared assets are rejected', async () => {
    expect(await readOcpack(enc.encode('not a zip'), hash)).toEqual({ ok: false, issues: [{ file: '.ocpack', path: '', message: 'notAZipFile' }] });
    const shared = await readOcpack(await ocpack({ ...MANIFEST, assetsFrom: 'other-pack' }), hash);
    expect(shared).toEqual({ ok: false, issues: [{ file: 'pack.json', path: '', message: 'archiveMustContainSharedAssets' }] });
  });
});

describe('parsePackJson', () => {
  test('keeps market and language out unless the file has them', () => {
    const parsed = parsePackJson(enc.encode(JSON.stringify(MANIFEST)));
    expect(parsed.ok && 'market' in parsed.manifest).toBe(false);
    expect(parsed.ok && 'language' in parsed.manifest).toBe(false);
  });

  test('reports a missing file, unreadable JSON and schema issues with their field path', () => {
    expect(parsePackJson(undefined)).toEqual({ ok: false, issues: [{ file: 'pack.json', path: '', message: 'fileNotFound' }] });
    const unreadable = parsePackJson(enc.encode('{'));
    expect(unreadable.ok === false && unreadable.issues[0]?.message).toMatch(/^unreadableFormat /);
    const bad = parsePackJson(enc.encode(JSON.stringify({ ...MANIFEST, rating: 'R' })));
    expect(bad.ok === false && bad.issues.map((i) => i.path)).toEqual(['rating']);
  });
});

async function readEntry(zip: Uint8Array, path: string): Promise<Uint8Array> {
  const { unzipSync } = await import('fflate');
  const bytes = unzipSync(zip)[path];
  if (!bytes) throw new Error(path);
  return bytes;
}

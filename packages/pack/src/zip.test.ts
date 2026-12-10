import { zipSync } from 'fflate';
import { afterEach, describe, expect, test } from 'vitest';
import { PackMessageError, setPackMessages } from './messages.ts';
import { ArchiveError, canonicalJson, hashFiles, readZip, signingPayload, unsafeName } from './zip.ts';

const enc = new TextEncoder();
afterEach(() => setPackMessages({}));

describe('canonicalJson', () => {
  test('sorts keys by code unit, drops undefined fields and keeps array holes as null', () => {
    expect(canonicalJson({ b: 1, a: [undefined, 'x'], c: undefined, B: { z: true, y: null } })).toBe('{"B":{"y":null,"z":true},"a":[null,"x"],"b":1}');
  });

  test('a value that JSON cannot encode is an error keyed for translation', () => {
    expect(() => canonicalJson(() => 1)).toThrow(PackMessageError);
    expect(() => canonicalJson(() => 1)).toThrow('cannotEncodeThisValueAsCanonicalJson {"value1":"function"}');
  });

  test('signingPayload signs everything but the signature field', () => {
    const payload = signingPayload({ signature: { sig: 'x' }, id: 'a', files: { b: '1' } });
    expect(new TextDecoder().decode(payload)).toBe('{"files":{"b":"1"},"id":"a"}');
  });
});

describe('readZip', () => {
  test('reads entries back and hashes them in path order', async () => {
    const files = readZip(zipSync({ 'b.txt': enc.encode('b'), 'a/x.txt': enc.encode('a') }));
    expect(Object.keys(files).sort()).toEqual(['a/x.txt', 'b.txt']);
    const seen: string[] = [];
    await hashFiles(files, async (bytes) => { seen.push(new TextDecoder().decode(bytes)); return 'h'; });
    expect(seen).toEqual(['a', 'b']);
  });

  test('limits and unsafe paths fail with ArchiveError carrying the message key', () => {
    const zip = zipSync({ 'a.txt': enc.encode('aaaa'), 'b.txt': enc.encode('b') });
    const tooMany = catchArchive(() => readZip(zip, { entries: 1, bytes: 100 }));
    expect(tooMany.key).toBe('tooManyEntriesMaximum');
    expect(tooMany.message).toBe('tooManyEntriesMaximum {"count":2,"entries":1}');
    expect(catchArchive(() => readZip(zip, { entries: 10, bytes: 2 })).key).toBe('unpackedSizeExceedsBytes');
    expect(catchArchive(() => readZip(enc.encode('nope'))).key).toBe('notAZipFile');
    expect(catchArchive(() => readZip(zipSync({ '../evil.txt': enc.encode('x') }))).message).toBe('pathContains: ../evil.txt');
  });

  test('unsafeName names why a path could leave the archive', () => {
    expect(['a/b.txt', 'a\\b', 'a\0', '/abs', 'C:/x', 'a/../b', 'a//b'].map(unsafeName))
      .toEqual([undefined, 'pathContainsABackslash', 'pathContainsANulByte', 'absolutePath', 'absolutePath', 'pathContains', 'emptyPathSegment']);
  });

  test('a translation set with setPackMessages is used for messages', () => {
    setPackMessages({ message: (key) => `translated:${key}` });
    expect(catchArchive(() => readZip(enc.encode('nope'))).message).toBe('translated:notAZipFile');
  });
});

function catchArchive(run: () => unknown): ArchiveError {
  try {
    run();
  } catch (error) {
    if (error instanceof ArchiveError) return error;
    throw error;
  }
  throw new Error('expected an ArchiveError');
}

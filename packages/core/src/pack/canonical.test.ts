import { describe, expect, test } from 'vitest';
import { canonicalJson, signingPayload } from './canonical.ts';
import { PackManifestSchema } from '@brnd-corp/altr-pack';

const manifest = PackManifestSchema.parse({
  id: 'mail', version: '1.0.0', name: '집배원', kind: 'character', creator: '나', rating: 'all', price: 0, license: 'CC-BY-4.0',
  files: { 'pack.json': 'sha256-AAAA', 'character.yaml': 'sha256-BBBB' },
});

describe('canonicalJson', () => {
  test('objects with keys in different order give the same string', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 2], c: 'x' } })).toBe(canonicalJson({ a: { c: 'x', d: [1, 2] }, b: 1 }));
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  test('array order is kept, nested objects inside arrays are sorted', () => {
    expect(canonicalJson([3, { z: 1, y: 2 }, 1])).toBe('[3,{"y":2,"z":1},1]');
  });

  test('undefined keys are left out, numbers and literals as JSON.stringify writes them', () => {
    expect(canonicalJson({ a: undefined, b: null, c: 1.5, d: true, e: 1e21 })).toBe('{"b":null,"c":1.5,"d":true,"e":1e+21}');
  });

  test('Korean is not escaped', () => {
    expect(canonicalJson({ name: '집배원' })).toBe('{"name":"집배원"}');
  });
});

describe('signingPayload', () => {
  test('is the same with or without a signature', () => {
    const signed = { ...manifest, signature: { alg: 'ed25519' as const, keyId: 'k', sig: 's' } };
    expect(signingPayload(signed)).toEqual(signingPayload(manifest));
  });

  test('is the UTF-8 of the canonical manifest, files included', () => {
    const text = new TextDecoder().decode(signingPayload(manifest));
    expect(text).toBe(canonicalJson(manifest));
    expect(text).toContain('"files":{"character.yaml":"sha256-BBBB","pack.json":"sha256-AAAA"}');
    expect(signingPayload(manifest)).toEqual(new TextEncoder().encode(text));
    expect(text).toContain('집배원');
  });
});

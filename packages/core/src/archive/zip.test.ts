/// <reference types="node" />
import { describe, expect, test } from 'vitest';
import { Zip, ZipPassThrough } from 'fflate';
import { buildOcpack } from '../pack/ocpack.ts';
import { canonicalJson, deterministicZip, hashFiles, readZip } from './zip.ts';

const enc = new TextEncoder();

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('archive zip kernel', () => {
  test('checks destination equivalence while preserving original archive names', () => {
    const name = 'assets/cafe\u0301.png';
    const single = { [name]: enc.encode('first') };
    expect(Object.keys(readZip(deterministicZip(single)))).toEqual([name]);
    expect(() => readZip(deterministicZip({ ...single, 'assets/CAFÉ.png': enc.encode('second') }))).toThrow(/같은 이름/);
  });

  test('rejects equivalent file and directory destinations before extraction', () => {
    for (const other of ['ASSETS/CAFÉ/', 'ASSETS/CAFÉ/cover.png']) {
      const zip = deterministicZip({ 'assets/cafe\u0301': enc.encode('file'), [other]: new Uint8Array() });
      expect(() => readZip(zip)).toThrow(/같은 이름/);
    }
  });

  test('readZip은 __proto__ 엔트리도 자체 키로 보존한다', () => {
    const chunks: Uint8Array[] = [];
    const zip = new Zip((error, chunk) => {
      if (error) throw error;
      chunks.push(chunk);
    });
    const entry = new ZipPassThrough('__proto__');
    zip.add(entry);
    entry.push(new Uint8Array([42]), true);
    zip.end();
    const input = Buffer.concat(chunks);
    const files = readZip(input);
    input.fill(0);
    expect(Object.getPrototypeOf(files)).toBeNull();
    expect(Object.hasOwn(files, '__proto__')).toBe(true);
    expect(files['__proto__']).toEqual(new Uint8Array([42]));
  });

  test('결정적 ZIP은 입력 순서와 무관하게 골든 바이트를 만든다', () => {
    const first = deterministicZip({
      'b.txt': enc.encode('두 번째'),
      'a.txt': enc.encode('첫 번째'),
    });
    const second = deterministicZip({
      'a.txt': enc.encode('첫 번째'),
      'b.txt': enc.encode('두 번째'),
    });

    expect(first).toEqual(second);
    expect(hex(first)).toBe('504b03041400000008000000210061b9312a0d0000000a00000005000000612e7478747bb369b5c2eb4d1d6f96ef0000504b030414000000080000002100555336ab0d0000000a00000005000000622e7478747b3d7182c2eb4d1d6f96ef0000504b010214001400000008000000210061b9312a0d0000000a000000050000000000000000000000000000000000612e747874504b0102140014000000080000002100555336ab0d0000000a000000050000000000000000000000000030000000622e747874504b0506000000000200020066000000600000000000');

    const read = readZip(first);
    expect(read).toEqual({
      'a.txt': enc.encode('첫 번째'),
      'b.txt': enc.encode('두 번째'),
    });
  });

  test('결정적 .ocpack 골든 바이트는 추출 전후에도 유지된다', async () => {
    const built = await buildOcpack({
      files: {
        'pack.json': enc.encode(JSON.stringify({
          id: 'mail', version: '0.1.0', name: '집배원', kind: 'character', creator: '나', rating: 'all', price: 0, license: 'CC-BY-4.0',
          cover: 'assets/cover.png',
        })),
        'character.yaml': enc.encode('id: mail\n'),
        'assets/cover.png': new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
      },
      hash: async () => 'sha256-AAAA',
    });

    expect(hex(built.zip)).toBe('504b0304140000000800000021000ba791c70900000007000000100000006173736574732f636f7665722e706e67eb0cf0736764620600504b030414000000080000002100ba6c74c50b000000090000000e0000006368617261637465722e79616d6ccb4cb152c84dcccce10200504b0304140000000800000021005144251ed10000004e010000090000007061636b2e6a736f6e658f3d8a02411085f339c530f1ceececb26b60a65ec054c4a0e829b5b17fa4ba11444c3c8166820730f55e7a08ab7a14443b7b5fbdaad76f93e579a19ba29b1716b429be44af9082f64e605dfd54754b1d5814743b1fae97cbedb46ff142bbb4aee640a022528b1521444f32b9ee8e2d2388dacd048179442d492bb95a276558b890520683b23f2aff9ee184ca5b8baec166487ea51bfe22dbc693348d307b51ca7381941202c6f09d74b5e4e4349e6a83e296ea2c3f4cbc18e6f0fbdf297bfcd28e1c7dd6abd660cdbb893ddb6c9bdd01504b01021400140000000800000021000ba791c709000000070000001000000000000000000000000000000000006173736574732f636f7665722e706e67504b0102140014000000080000002100ba6c74c50b000000090000000e00000000000000000000000000370000006368617261637465722e79616d6c504b01021400140000000800000021005144251ed10000004e01000009000000000000000000000000006e0000007061636b2e6a736f6e504b05060000000003000300b1000000660100000000');
    expect(readZip(built.zip)).toMatchObject({
      'character.yaml': enc.encode('id: mail\n'),
      'assets/cover.png': new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
    });
  });

  test('canonical JSON은 객체 키와 서명 바이트를 고정한다', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  test('hashFiles는 경로순으로 주입된 해시를 추출한다', async () => {
    const calls: string[] = [];
    const hashes = await hashFiles({ b: enc.encode('b'), a: enc.encode('a') }, async (bytes) => {
      const value = new TextDecoder().decode(bytes);
      calls.push(value);
      return `sha256-${value}`;
    });

    expect(calls).toEqual(['a', 'b']);
    expect(hashes).toEqual({ a: 'sha256-a', b: 'sha256-b' });
  });

  test('readZip은 공용 엔트리·바이트 한도를 적용한다', () => {
    const zip = deterministicZip({ a: enc.encode('a'), b: enc.encode('b') });
    expect(() => readZip(zip, { entries: 1, bytes: 100 })).toThrow('항목이 너무 많습니다');
    expect(() => readZip(zip, { entries: 10, bytes: 1 })).toThrow('풀면 너무 큽니다');
  });
});

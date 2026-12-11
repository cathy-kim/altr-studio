/// <reference types="node" />
import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { describe, expect, test, vi } from 'vitest';
import { deterministicZip, readZip, signingPayload } from '../archive/zip.ts';
import { buildOcplugin, computeTrust, readOcplugin, type PluginManifest, type TrustedKey, type VerifyEd25519 } from './index.ts';

const enc = new TextEncoder();
const path = 'skills/hello/SKILL.md';
const content = enc.encode('hello');
const assets = [{ path, bytes: content }];
const digest = (bytes: Uint8Array) => `sha256-${createHash('sha256').update(bytes).digest('base64')}`;
const manifest: PluginManifest = {
  manifestVersion: 1, id: 'hello', version: '1.0.0', name: 'Hello', command: '/hello',
  contains: { skills: [path], mcp: [] }, chat: false, runs_on: ['desktop'],
  permissions: { fs: { read: ['plugin:**'], write: [] }, net: [], accounts: [], cost: 'subscription', adult: false },
  tools: [], price: { mode: 'free' }, license: 'personal', author: { id: 'author', name: 'Author' },
  files: { [path]: digest(content) },
};
const pair = generateKeyPairSync('ed25519');
const publicKey = pair.publicKey.export({ format: 'jwk' }).x!;
const key: TrustedKey = { kid: 'market-1', scope: 'prod', publicKey };
const signed: PluginManifest = {
  ...manifest,
  signature: { alg: 'ed25519', keyId: key.kid, sig: sign(null, signingPayload(manifest), pair.privateKey).toString('base64url') },
};
const verifyEd25519: VerifyEd25519 = async (raw, message, sig) => verify(null, message,
  createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(raw).toString('base64url') } }), sig);
const market = { origin: 'market' as const, keys: [key], verify: verifyEd25519 };
const local = { ...market, origin: 'file' as const };
function archive(doc: object, files: Record<string, Uint8Array> = { [path]: content }): Uint8Array {
  return deterministicZip({ ...files, 'plugin.json': enc.encode(JSON.stringify(doc)) });
}

describe('.ocplugin 서명', () => {
  test('신뢰 키 검증 뒤 verified와 서명을 지운 설치 바이트를 반환한다', async () => {
    const verifier = vi.fn(verifyEd25519);
    const read = await readOcplugin(archive(signed), { ...market, verify: verifier });
    expect(verifier).toHaveBeenCalledExactlyOnceWith(new Uint8Array(Buffer.from(publicKey, 'base64url')), signingPayload(manifest),
      new Uint8Array(Buffer.from(signed.signature!.sig, 'base64url')));
    expect(read).toMatchObject({ ok: true, trust: 'verified', kind: 'skill', manifest });
    if (!read.ok) throw new Error('설치 실패');
    expect(read.manifest).not.toHaveProperty('signature');
    expect(JSON.parse(new TextDecoder().decode(read.files['plugin.json']))).toEqual(manifest);
    expect(read.files[path]).toEqual(content);
  });

  test('한 바이트 변조 및 누락·추가 파일은 서명 검증 전에 거절한다', async () => {
    const verifier = vi.fn(verifyEd25519);
    const variants: Record<string, Uint8Array>[] = [{ [path]: enc.encode('hellO') }, {}, { [path]: content, extra: content }];
    for (const files of variants) {
      expect(await readOcplugin(archive(signed, files), { ...market, verify: verifier })).toMatchObject({ ok: false });
    }
    expect(verifier).not.toHaveBeenCalled();
    expect(await computeTrust({ ...market, manifest: signed, files: [{ path, bytes: enc.encode('hellO') }] }))
      .toEqual({ ok: false, reason: 'bad_signature' });
  });

  test('본문과 해시를 함께 바꾸거나 manifest를 바꾸면 Ed25519가 거절한다', async () => {
    const changed = enc.encode('hellO');
    for (const zip of [archive({ ...signed, files: { [path]: digest(changed) } }, { [path]: changed }), archive({ ...signed, version: '1.0.1' })]) {
      expect(await readOcplugin(zip, local)).toMatchObject({ ok: false, reason: 'bad_signature' });
    }
  });

  test('서명 없음은 파일에서 local-unsigned, 마켓에서 거절, 동봉 출처에서만 builtin이다', async () => {
    const zip = archive(manifest);
    expect(await readOcplugin(zip, local)).toMatchObject({ ok: true, trust: 'local-unsigned' });
    expect(await readOcplugin(zip, market)).toMatchObject({ ok: false, reason: 'missing_signature_for_market' });
    expect(await readOcplugin(zip, { ...local, origin: 'bundled' })).toMatchObject({ ok: true, trust: 'builtin' });
  });

  test('모르는 kid·폐기 키·검증 실패는 unsigned로 내리지 않는다', async () => {
    const zip = archive(signed);
    expect(await readOcplugin(zip, { ...local, keys: [] })).toMatchObject({ ok: false, reason: 'unknown_key' });
    expect(await readOcplugin(zip, { ...local, keys: [{ ...key, revoked: true }] })).toMatchObject({ ok: false, reason: 'revoked_key' });
    for (const origin of ['file', 'market', 'bundled'] as const) {
      expect(await readOcplugin(zip, { ...market, origin, verify: async () => false })).toMatchObject({ ok: false, reason: 'bad_signature' });
    }
  });

  test('builtin 사칭 필드·예약 명령과 파일 해시 없는 서명을 거절한다', async () => {
    for (const doc of [{ ...manifest, trust: 'builtin' }, { ...manifest, origin: 'bundled' }, { ...manifest, command: '/humanize' }]) {
      expect(await readOcplugin(archive(doc), local)).toMatchObject({ ok: false });
      expect((await computeTrust({ ...local, manifest: doc, files: assets })).ok).toBe(false);
    }
    const unsignedIndex = { ...manifest, files: undefined };
    const sig = sign(null, signingPayload(unsignedIndex), pair.privateKey).toString('base64url');
    expect(await readOcplugin(archive({ ...unsignedIndex, signature: { ...signed.signature, sig } }), market)).toMatchObject({ ok: false });
  });

  test('쓰기·읽기는 같은 해시 목록과 결정적 ZIP을 사용한다', async () => {
    const built = await buildOcplugin({ manifest: { ...manifest, files: undefined }, files: assets });
    expect(built.manifest).toEqual(manifest);
    expect((await buildOcplugin({ manifest, files: assets })).zip).toEqual(built.zip);
    expect((await readOcplugin(built.zip, local))).toMatchObject({ ok: true, trust: 'local-unsigned' });
    const sealed = await buildOcplugin({ manifest: signed, files: assets });
    expect(sealed.manifest.signature).toEqual(signed.signature);
    expect(await readOcplugin(sealed.zip, market)).toMatchObject({ ok: true, trust: 'verified' });
    expect(readZip(sealed.zip)[path]).toEqual(content);
  });

  test('선언한 스킬은 쓰기·읽기 모두 실제 콘텐츠에 있어야 한다', async () => {
    const missing = { ...manifest, files: {} };
    await expect(buildOcplugin({ manifest: missing, files: [] })).rejects.toThrow(path);
    const zip = archive(missing, {});
    expect(await readOcplugin(zip, local)).toMatchObject({ ok: false });
    expect(await computeTrust({ ...local, manifest: missing, files: [] })).toMatchObject({ ok: false });
  });
});

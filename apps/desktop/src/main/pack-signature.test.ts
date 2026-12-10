/**
 * verifyLocalPackSignature 테스트
 *
 * - prod 범위에서 고정 키 목록에 없는 키로 서명된 팩을 거부한다
 * - prod 범위에서 고정 키 목록에 있는 키로 서명된 팩을 허용한다
 * - local-dev 범위(OC_SERVER_URL=127.0.0.1)에서는 기존 동작이 유지된다
 * - 서명이 없으면 false 를 반환한다
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { signingPayload, type PackManifest } from '@opencharacter/core/studio';
import { PluginStore } from '@opencharacter/node/studio';
import { verifyLocalPackSignature } from './pack-signature.ts';

// ──────────────────────────────────────────────
// 헬퍼
// ──────────────────────────────────────────────
function makeKey() {
  const { privateKey } = generateKeyPairSync('ed25519');
  const publicKey = createPublicKey(privateKey).export({ format: 'jwk' }).x as string;
  const kid = 'test-' + publicKey.slice(0, 8);
  return { privateKey, publicKey, kid };
}

function makeManifest(overrides: Partial<PackManifest> = {}): PackManifest {
  return {
    id: 'test-pack', name: '테스트', version: '1.0.0', creator: '작가',
    rating: 'all', kind: 'story', price: 0, license: 'personal',
    recommendedProviders: [], tags: [], ...overrides,
  };
}

function signManifest(manifest: PackManifest, privateKey: ReturnType<typeof makeKey>['privateKey'], kid: string): PackManifest {
  const sig = sign(null, signingPayload(manifest), privateKey).toString('base64url');
  return { ...manifest, signature: { alg: 'ed25519', keyId: kid, sig } };
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const c of cleanups.splice(0).reverse()) await c(); });

async function makeHome(keyScope: 'local-dev' | 'prod', publicKey: string, kid: string) {
  const home = await mkdtemp(join(tmpdir(), 'oc-sig-test-'));
  cleanups.push(() => rm(home, { recursive: true, force: true }));
  await new PluginStore(home).importTrustedKeys([{ kid, scope: keyScope, publicKey }]);
  return home;
}

// ──────────────────────────────────────────────
// 서명 없음
// ──────────────────────────────────────────────
describe('서명 없음', () => {
  test('signature 필드가 없으면 false 를 반환한다', async () => {
    const home = await mkdtemp(join(tmpdir(), 'oc-nosig-'));
    cleanups.push(() => rm(home, { recursive: true, force: true }));
    expect(verifyLocalPackSignature(home, makeManifest())).toBe(false);
  });
});

// ──────────────────────────────────────────────
// local-dev 범위 — 기존 동작 유지
// ──────────────────────────────────────────────
describe('local-dev 범위 (OC_SERVER_URL=127.0.0.1)', () => {
  test('신뢰 키로 서명된 팩은 검증에 성공한다', async () => {
    const { privateKey, publicKey, kid } = makeKey();
    const home = await makeHome('local-dev', publicKey, kid);
    vi.stubEnv('OC_SERVER_URL', 'http://127.0.0.1:9999');
    try {
      const manifest = signManifest(makeManifest(), privateKey, kid);
      expect(verifyLocalPackSignature(home, manifest, false)).toBe(true);
    } finally { vi.unstubAllEnvs(); }
  });

  test('알 수 없는 키로 서명된 팩은 에러를 던진다', async () => {
    const { privateKey, kid } = makeKey();
    const { publicKey: other } = makeKey();
    const home = await makeHome('local-dev', other, 'other-kid');
    vi.stubEnv('OC_SERVER_URL', 'http://127.0.0.1:9999');
    try {
      const manifest = signManifest(makeManifest(), privateKey, kid);
      expect(() => verifyLocalPackSignature(home, manifest, false)).toThrow();
    } finally { vi.unstubAllEnvs(); }
  });
});

// ──────────────────────────────────────────────
// prod 범위 — 고정 키 목록 검사
// ──────────────────────────────────────────────
describe('prod 범위 (서버 없음)', () => {
  test('고정 키 목록이 비어 있으면 prod 키로 서명된 팩을 거부한다 (FAIL CLOSED)', async () => {
    const { privateKey, publicKey, kid } = makeKey();
    const home = await makeHome('prod', publicKey, kid);
    // OC_PROD_SIGNER_PUBLIC_KEYS 없음 → 고정 목록 비어 있음 → 거부(FAIL CLOSED)
    const manifest = signManifest(makeManifest(), privateKey, kid);
    expect(() => verifyLocalPackSignature(home, manifest, false)).toThrow();
  });

  test('고정 키 목록이 있고 키가 목록에 있으면 검증에 성공한다', async () => {
    const { privateKey, publicKey, kid } = makeKey();
    const home = await makeHome('prod', publicKey, kid);
    vi.stubEnv('OC_PROD_SIGNER_PUBLIC_KEYS', publicKey);
    try {
      const manifest = signManifest(makeManifest(), privateKey, kid);
      expect(verifyLocalPackSignature(home, manifest, false)).toBe(true);
    } finally { vi.unstubAllEnvs(); }
  });

  test('고정 키 목록에 없는 키로 서명된 팩은 에러를 던진다 (https 호스팅 마켓에서 온 비고정 키 거부)', async () => {
    const { privateKey, publicKey, kid } = makeKey();
    const home = await makeHome('prod', publicKey, kid);
    const { publicKey: pinnedKey } = makeKey(); // 다른 키를 고정 목록에 넣는다
    vi.stubEnv('OC_PROD_SIGNER_PUBLIC_KEYS', pinnedKey);
    try {
      const manifest = signManifest(makeManifest(), privateKey, kid);
      expect(() => verifyLocalPackSignature(home, manifest, false)).toThrow();
    } finally { vi.unstubAllEnvs(); }
  });

  test('패키지된 빌드에서는 env 오버라이드를 무시하고 BUILD_KEYS 를 쓴다 → 비어 있으면 거부 (FAIL CLOSED)', async () => {
    const { privateKey, publicKey, kid } = makeKey();
    const home = await makeHome('prod', publicKey, kid);
    vi.stubEnv('OC_PROD_SIGNER_PUBLIC_KEYS', publicKey); // isPackaged=true 에서는 무시된다
    try {
      const manifest = signManifest(makeManifest(), privateKey, kid);
      // isPackaged=true → __BUILD_PROD_KEYS__(테스트 환경에서 빈 배열) 사용 → 거부
      expect(() => verifyLocalPackSignature(home, manifest, true)).toThrow();
    } finally { vi.unstubAllEnvs(); }
  });

  test('취소(revoked) 키도 고정 목록에 있으면 검증에 성공한다 (이전 키 로테이션 대응)', async () => {
    const { privateKey, publicKey, kid } = makeKey();
    // revoked=true 로 저장
    const home = await mkdtemp(join(tmpdir(), 'oc-sig-rev-'));
    cleanups.push(() => rm(home, { recursive: true, force: true }));
    await new PluginStore(home).importTrustedKeys([{ kid, scope: 'prod', publicKey, revoked: true }]);
    vi.stubEnv('OC_PROD_SIGNER_PUBLIC_KEYS', publicKey);
    try {
      const manifest = signManifest(makeManifest(), privateKey, kid);
      // 취소 키지만 고정 목록에 있으므로 검증 성공(verify-only)
      expect(verifyLocalPackSignature(home, manifest, false)).toBe(true);
    } finally { vi.unstubAllEnvs(); }
  });
});

describe('배포 빌드는 환경변수로 local-dev 범위가 되지 않는다', () => {
  test('127.0.0.1 OC_SERVER_URL·OPENCHARACTER_E2E 가 있어도 local-dev 키로 서명한 팩을 거부한다', async () => {
    const { privateKey, publicKey, kid } = makeKey();
    const home = await makeHome('local-dev', publicKey, kid);
    vi.stubEnv('OC_SERVER_URL', 'http://127.0.0.1:9999');
    vi.stubEnv('OPENCHARACTER_E2E', '1');
    try {
      const manifest = signManifest(makeManifest(), privateKey, kid);
      expect(verifyLocalPackSignature(home, manifest, false)).toBe(true);
      expect(() => verifyLocalPackSignature(home, manifest, true)).toThrow();
    } finally { vi.unstubAllEnvs(); }
  });
});

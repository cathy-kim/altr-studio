import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { createPublicKey, randomUUID, verify } from 'node:crypto';
import { readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { signingPayload, type PackManifest } from '@opencharacter/core/studio';
import { PluginStore } from '@opencharacter/node/studio';
import { getPinnedProdKeys, isPackagedBuild, signerScope } from './prod-keys.ts';

/**
 * 묶은 팩 manifest(파일 해시 포함)의 원본 서명을 이 기기의 신뢰 키로 검증한다.
 * 서명이 없으면 false, 검증하면 true, 키를 믿을 수 없거나 내용이 바뀌었으면 던진다.
 *
 * https 호스팅 마켓(prod 범위)에서 온 서명은 고정 공개 키 목록과도 대조한다.
 * isPackaged 가 false 인 개발 환경에서는 OC_PROD_SIGNER_PUBLIC_KEYS env 로 목록을 오버라이드할 수 있다.
 */
export function verifyLocalPackSignature(home: string, manifest: PackManifest, isPackaged = isPackagedBuild()): boolean {
  if (!manifest.signature) return false;
  const { keyId, sig } = manifest.signature;
  // 로컬 주소(127.0.0.1/localhost/[::1]) 또는 E2E 테스트 플래그만 local-dev; https 나 서버 없음은 prod
  const scope = signerScope(process.env.OC_SERVER_URL, process.env.OPENCHARACTER_E2E, isPackaged);
  const storeKeys = new PluginStore(home).keys().filter(key => key.kid === keyId && key.scope === scope);
  const key = storeKeys[0];
  if (storeKeys.length !== 1 || !key) throw new Error(desktopMessages('signatureCheckFailedUntrustedSigningKey'));
  if (scope === 'prod') {
    // 운영 범위: 고정 키 목록에 반드시 있어야 한다(FAIL CLOSED — 목록이 비어 있으면 거부).
    // 취소(revoked) 키도 목록에 있으면 검증에 허용한다(이전 키 로테이션 대응).
    const pinned = getPinnedProdKeys(isPackaged);
    if (pinned.length === 0 || !pinned.includes(key.publicKey)) {
      throw new Error(desktopMessages('signatureCheckFailedUntrustedSigningKey'));
    }
  } else if (key.revoked) {
    // local-dev 범위: 취소 키는 거부한다
    throw new Error(desktopMessages('signatureCheckFailedUntrustedSigningKey'));
  }
  const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: key.publicKey } });
  if (!verify(null, signingPayload(manifest), publicKey, Buffer.from(sig, 'base64url'))) throw new Error(desktopMessages('signatureCheckFailedPackageHasChanged'));
  return true;
}

/**
 * 서명은 묶음의 파일 해시까지 덮으므로 Studio 에서 팩을 고치면 더는 맞지 않는다.
 * 편집 경로마다 pack.json 의 서명을 지워 "서명이 있으면 검증된 원본" 이라는 불변식을 지킨다.
 * 호출자는 같은 팩의 pack.json 쓰기와 겹치지 않도록 'studio-<id>' 잠금 안에서 부른다.
 */
export async function dropLocalSignature(packDir: string): Promise<void> {
  const file = join(packDir, 'pack.json');
  if (await realpath(file) !== join(await realpath(packDir), 'pack.json')) throw new Error(desktopMessages('linkedFilesCannotBeEdited'));
  const manifest: unknown = JSON.parse(await readFile(file, 'utf8'));
  if (!manifest || typeof manifest !== 'object' || !('signature' in manifest)) return;
  const { signature: _removed, ...unsigned } = manifest as Record<string, unknown>;
  const temp = file + '.' + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(unsigned, null, 2), { flag: 'wx', mode: 0o600 });
    await rename(temp, file);
  } finally { await rm(temp, { force: true }); }
}

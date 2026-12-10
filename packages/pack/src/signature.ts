// 매니페스트(pack.json·plugin.json) 서명 검증. 서명 발급·키 보관·운영 키 고정은 이 패키지에 없다:
// 검증할 공개 키 목록(keys)과 ed25519 검증 함수(verify)는 부르는 쪽이 넘긴다.
import type { Signature } from './schema.ts';
import { signingPayload } from './zip.ts';

/** 믿는 서명 키 하나. publicKey 는 ed25519 공개 키 32바이트의 base64url. */
export interface TrustedKey { kid: string; publicKey: string; scope: 'local-dev' | 'prod'; revoked?: boolean }
export type VerifyEd25519 = (publicKey: Uint8Array, message: Uint8Array, sig: Uint8Array) => Promise<boolean>;
export type SignatureFailureReason = 'bad_signature' | 'revoked_key' | 'unknown_key';
export type SignatureCheck = { ok: true; key: TrustedKey } | { ok: false; reason: SignatureFailureReason };

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 정확히 size 바이트를 담은 패딩 없는 base64url 만 푼다. 다르게 써도 같은 바이트가 되는 표기는 받지 않는다. */
export function decodeBase64Url(value: string, size: number): Uint8Array<ArrayBuffer> | undefined {
  if (value.length !== Math.ceil(size * 4 / 3) || !/^[A-Za-z0-9_-]+$/u.test(value)) return undefined;
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return base64UrlEncode(bytes) === value ? bytes : undefined;
}

/**
 * manifest.signature 를 keys 로 검증한다. 서명 대상은 signature 를 뺀 manifest 의 정규 JSON(signingPayload)이다.
 * 같은 keyId 의 키가 하나도 없거나 둘 이상이면, 또는 keys 의 범위(scope)가 섞여 있으면 unknown_key,
 * 그 keyId 에 취소된 키가 있으면 revoked_key, 형식·서명이 맞지 않으면 bad_signature.
 */
export async function verifyManifestSignature(
  manifest: object & { signature?: Signature },
  keys: readonly TrustedKey[],
  verify: VerifyEd25519,
): Promise<SignatureCheck> {
  const bad = { ok: false, reason: 'bad_signature' } as const;
  const signature = manifest.signature;
  if (!signature) return bad;
  const matches = keys.filter((k) => k.kid === signature.keyId);
  if (matches.some((k) => k.revoked)) return { ok: false, reason: 'revoked_key' };
  const key = matches[0];
  if (!key || matches.length !== 1 || keys.some((k) => k.scope !== key.scope)) return { ok: false, reason: 'unknown_key' };
  if (signature.alg !== 'ed25519') return bad;
  const publicKey = decodeBase64Url(key.publicKey, 32);
  const sig = decodeBase64Url(signature.sig, 64);
  if (!publicKey || !sig) return bad;
  try {
    if (!await verify(publicKey, signingPayload(manifest), sig)) return bad;
  } catch {
    return bad;
  }
  return { ok: true, key };
}

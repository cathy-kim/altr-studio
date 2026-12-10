import { describe, expect, test } from 'vitest';
import { base64UrlEncode, decodeBase64Url, verifyManifestSignature, type TrustedKey, type VerifyEd25519 } from './signature.ts';
import { signingPayload } from './zip.ts';

const verify: VerifyEd25519 = async (raw, message, sig) => {
  const key = await crypto.subtle.importKey('raw', new Uint8Array(raw), 'Ed25519', false, ['verify']);
  return crypto.subtle.verify('Ed25519', key, new Uint8Array(sig), new Uint8Array(message));
};

async function signer(kid: string) {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
  const publicKey = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const sign = async <T extends object>(manifest: T) => {
    const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, new Uint8Array(signingPayload(manifest))));
    return { ...manifest, signature: { alg: 'ed25519' as const, keyId: kid, sig: base64UrlEncode(sig) } };
  };
  const key: TrustedKey = { kid, publicKey, scope: 'prod' };
  return { key, sign };
}

const manifest = { id: 'mail', version: '0.1.0', files: { 'character.yaml': 'sha256-AAAA' } };

describe('verifyManifestSignature', () => {
  test('accepts a manifest signed by the one trusted key with that id', async () => {
    const { key, sign } = await signer('k1');
    expect(await verifyManifestSignature(await sign(manifest), [key], verify)).toEqual({ ok: true, key });
  });

  test('a changed manifest, an unknown or revoked key and mixed key scopes are rejected', async () => {
    const { key, sign } = await signer('k1');
    const signed = await sign(manifest);
    const changed = { ...signed, version: '0.1.1' };
    expect(await verifyManifestSignature(changed, [key], verify)).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await verifyManifestSignature(signed, [{ ...key, kid: 'other' }], verify)).toEqual({ ok: false, reason: 'unknown_key' });
    expect(await verifyManifestSignature(signed, [key, key], verify)).toEqual({ ok: false, reason: 'unknown_key' });
    expect(await verifyManifestSignature(signed, [key, { ...key, kid: 'dev', scope: 'local-dev' }], verify)).toEqual({ ok: false, reason: 'unknown_key' });
    expect(await verifyManifestSignature(signed, [{ ...key, revoked: true }], verify)).toEqual({ ok: false, reason: 'revoked_key' });
  });

  test('a missing signature, a malformed key or signature and a throwing verifier are bad signatures', async () => {
    const { key, sign } = await signer('k1');
    const signed = await sign(manifest);
    expect(await verifyManifestSignature(manifest, [key], verify)).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await verifyManifestSignature(signed, [{ ...key, publicKey: key.publicKey + 'A' }], verify)).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await verifyManifestSignature({ ...signed, signature: { ...signed.signature, sig: 'short' } }, [key], verify)).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await verifyManifestSignature(signed, [key], async () => { throw new Error('boom'); })).toEqual({ ok: false, reason: 'bad_signature' });
  });
});

describe('decodeBase64Url', () => {
  test('decodes exactly the given size and refuses padded or non-canonical text', () => {
    const bytes = new Uint8Array([0xfb, 0xff, 0x01]);
    expect(base64UrlEncode(bytes)).toBe('-_8B');
    expect(decodeBase64Url('-_8B', 3)).toEqual(bytes);
    expect(decodeBase64Url('-_8B', 4)).toBeUndefined();
    expect(decodeBase64Url('+/8B', 3)).toBeUndefined();
    expect(decodeBase64Url('AB', 1)).toBeUndefined();
    expect(decodeBase64Url('AA', 1)).toEqual(new Uint8Array([0]));
  });
});

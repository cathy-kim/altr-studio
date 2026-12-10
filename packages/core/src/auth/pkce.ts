import { base64UrlEncode } from './oauth.ts';

export interface Pkce {
  verifier: string;
  challenge: string;
}

/** RFC 7636 의 S256 방식. 무작위 바이트 생성은 주입받는다. */
export async function createPkce(randomBytes: (length: number) => Uint8Array): Promise<Pkce> {
  const verifier = base64UrlEncode(randomBytes(32));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64UrlEncode(new Uint8Array(digest)) };
}

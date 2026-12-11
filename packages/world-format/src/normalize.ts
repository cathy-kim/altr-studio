/**
 * 글 정규화와 세계 해시. 서버가 저장하는 정규화와 같은 결과를 내야 한다(parity.test.ts).
 * 해시는 키를 정렬한 JSON 의 sha256 이라 키 순서와 무관하다. node 내장 없이 globalThis.crypto.subtle 을 쓴다.
 */

/** 줄바꿈을 \n 으로 맞추고 NFC 로 합친 뒤 앞뒤 공백을 지운다. */
export function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, '\n').normalize('NFC').trim();
}

// 전각·띄어 쓴 'http(s)://' 와, 미디어 타입·',' ·';base64' 가 뒤따르는 'data:' 를 URL 로 본다.
// 'data: 이번 주' 처럼 산문 속 'data:' 는 통과시킨다.
const WEB_SCHEME = /h\s*t\s*t\s*p\s*s?\s*:\s*\/\s*\//i;
const DATA_SCHEME = /\bdata\s*:\s*(?:[a-z0-9.+-]+\/[a-z0-9.+-]+|,|;base64)/i;

/** 글 안에 URL(http·https·data:)이 있는지. NFKC 로 접은 뒤 본다. */
export function hasUrl(text: string): boolean {
  const folded = String(text).normalize('NFKC');
  return WEB_SCHEME.test(folded) || DATA_SCHEME.test(folded);
}

/** 줄바꿈(\n)·탭·CR 을 뺀 제어 문자. */
export const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
/** 짝 없는 서로게이트가 없는 올바른 유니코드인지. */
export const isWellFormedText = (text: string): boolean => !LONE_SURROGATE.test(text);

/** 글자 수(코드 포인트). */
export const codePoints = (text: string): number => [...text].length;

/** UTF-8 바이트 수. */
export const byteLength = (text: string): number => new TextEncoder().encode(text).length;

const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) out[key] = sortKeys((value as Record<string, unknown>)[key]);
  return out;
};

/** 객체 키를 사전순으로 정렬한 JSON. 배열 순서는 그대로 둔다. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value)) ?? '';
}

/** UTF-8 글의 sha256(소문자 16진수). */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** 세계(정규화된 world)의 내용 해시. 키 순서와 무관하다. 올리기 뒤 같은 세계인지 대조할 때 쓴다. */
export function worldHash(world: unknown): Promise<string> {
  return sha256Hex(canonicalJson(world));
}

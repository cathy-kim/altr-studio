// 그림·소리 파일 머리만 읽어 형식과 크기를 알아낸다(파일 전체를 풀지 않는다). 팩 검사와 플러그인 목록 그림 검사가 같이 쓴다.

/** 팩 안 그림 하나의 정보. path 는 팩 폴더 기준 상대 경로다. */
export interface AssetInfo {
  path: string;
  bytes: number;
  width?: number;
  height?: number;
  format: 'png' | 'jpg' | 'webp' | 'audio' | 'video' | 'other';
}

function u16be(b: Uint8Array, at: number): number {
  return ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
}

function u32be(b: Uint8Array, at: number): number {
  return (u16be(b, at) * 0x10000) + u16be(b, at + 2);
}

function u24le(b: Uint8Array, at: number): number {
  return (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16);
}

function ascii(b: Uint8Array, at: number, length: number): string {
  return String.fromCharCode(...b.subarray(at, at + length));
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegSize(b: Uint8Array): { width: number; height: number } | undefined {
  let at = 2;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return undefined;
    const marker = b[at + 1] ?? 0;
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
    const length = u16be(b, at + 2);
    if (JPEG_SOF.has(marker)) {
      if (at + 9 > b.length) return undefined;
      return { height: u16be(b, at + 5), width: u16be(b, at + 7) };
    }
    if (length < 2) return undefined;
    at += 2 + length;
  }
  return undefined;
}

function webpSize(b: Uint8Array): { width: number; height: number } | undefined {
  const chunk = ascii(b, 12, 4);
  if (chunk === 'VP8 ' && b.length >= 30) {
    return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  }
  if (chunk === 'VP8L' && b.length >= 25 && b[20] === 0x2f) {
    const b0 = b[21] ?? 0; const b1 = b[22] ?? 0; const b2 = b[23] ?? 0; const b3 = b[24] ?? 0;
    return { width: 1 + (b0 | ((b1 & 0x3f) << 8)), height: 1 + ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)) };
  }
  if (chunk === 'VP8X' && b.length >= 30) {
    return { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
  }
  return undefined;
}

export function assetInfo(path: string, bytes: Uint8Array): Pick<AssetInfo, 'width' | 'height' | 'format'> {
  const tag = ascii(bytes, 0, 4);
  if ((path.endsWith('.mp3') && (tag.startsWith('ID3') || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)))
    || (path.endsWith('.ogg') && tag === 'OggS')
    || (path.endsWith('.wav') && tag === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE')
    || (path.endsWith('.m4a') && ascii(bytes, 4, 4) === 'ftyp')) return { format: 'audio' };
  if (path.endsWith('.mp4') && ascii(bytes, 4, 4) === 'ftyp') return { format: 'video' };
  return imageInfo(bytes);
}

function u16le(b: Uint8Array, at: number): number {
  return (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
}

/** 그림 머리만 읽어 형식과 크기를 알아낸다. 그림 전체를 풀지 않는다. */
export function imageInfo(bytes: Uint8Array): Pick<AssetInfo, 'width' | 'height' | 'format'> {
  if (bytes.length >= 24 && PNG_SIGNATURE.every((v, i) => bytes[i] === v) && ascii(bytes, 12, 4) === 'IHDR') {
    return { format: 'png', width: u32be(bytes, 16), height: u32be(bytes, 20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const size = jpegSize(bytes);
    return size ? { format: 'jpg', ...size } : { format: 'jpg' };
  }
  if (bytes.length >= 16 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    const size = webpSize(bytes);
    return size ? { format: 'webp', ...size } : { format: 'webp' };
  }
  return { format: 'other' };
}

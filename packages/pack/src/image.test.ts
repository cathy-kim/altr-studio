import { describe, expect, test } from 'vitest';
import { assetInfo, imageInfo } from './image.ts';

function bytes(...parts: Array<number[] | string>): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === 'string') for (const ch of part) out.push(ch.charCodeAt(0));
    else out.push(...part);
  }
  return new Uint8Array(out);
}

describe('imageInfo', () => {
  test('PNG width and height from IHDR', () => {
    const png = bytes([137, 80, 78, 71, 13, 10, 26, 10], [0, 0, 0, 13], 'IHDR', [0, 0, 2, 88], [0, 0, 3, 32], [8, 6, 0, 0, 0]);
    expect(imageInfo(png)).toEqual({ format: 'png', width: 600, height: 800 });
  });

  test('JPEG size from the SOF0 marker after an APP0 segment', () => {
    const jpeg = bytes([0xff, 0xd8], [0xff, 0xe0, 0, 4, 0, 0], [0xff, 0xc0, 0, 11, 8], [0x03, 0x20], [0x02, 0x58], [3, 0, 0, 0]);
    expect(imageInfo(jpeg)).toEqual({ format: 'jpg', width: 600, height: 800 });
  });

  test('JPEG progressive SOF2 too', () => {
    const jpeg = bytes([0xff, 0xd8], [0xff, 0xc2, 0, 11, 8], [0, 40], [0, 30], [3, 0, 0, 0]);
    expect(imageInfo(jpeg)).toEqual({ format: 'jpg', width: 30, height: 40 });
  });

  test('WebP lossy VP8', () => {
    const webp = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8 ', [0, 0, 0, 0], [0, 0, 0], [0x9d, 0x01, 0x2a], [0x58, 0x02], [0x20, 0x03]);
    expect(imageInfo(webp)).toEqual({ format: 'webp', width: 600, height: 800 });
  });

  test('WebP lossless VP8L', () => {
    // width-1 = 599, height-1 = 799 을 14비트씩 이어 붙인다.
    const bits = 599 | (799 << 14);
    const webp = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8L', [0, 0, 0, 0], [0x2f], [bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >>> 24) & 0xff]);
    expect(imageInfo(webp)).toEqual({ format: 'webp', width: 600, height: 800 });
  });

  test('WebP extended VP8X', () => {
    const webp = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [0, 0, 0, 0], [0x57, 0x02, 0], [0x1f, 0x03, 0]);
    expect(imageInfo(webp)).toEqual({ format: 'webp', width: 600, height: 800 });
  });

  test('anything else is other with no size', () => {
    expect(imageInfo(bytes('GIF89a', [1, 0, 1, 0]))).toEqual({ format: 'other' });
    expect(imageInfo(new Uint8Array([0x89, 0x50]))).toEqual({ format: 'other' });
  });
});

describe('assetInfo', () => {
  const ftyp = new Uint8Array([0, 0, 0, 24, ...'ftypisom'.split('').map(c => c.charCodeAt(0))]);

  test('an mp4 with an ftyp box is a video asset', () => {
    expect(assetInfo('assets/cg-1.mp4', ftyp)).toEqual({ format: 'video' });
    expect(assetInfo('assets/cg-1.mp4', new Uint8Array(12)).format).toBe('other');
  });

  test('audio files are recognised by their header, images fall through to imageInfo', () => {
    expect(assetInfo('assets/bgm.ogg', bytes('OggS', [0, 0]))).toEqual({ format: 'audio' });
    expect(assetInfo('assets/bgm.wav', bytes('RIFF', [0, 0, 0, 0], 'WAVE'))).toEqual({ format: 'audio' });
    expect(assetInfo('assets/bgm.ogg', bytes('RIFF'))).toEqual({ format: 'other' });
  });
});

import { describe, expect, test } from 'vitest';
import { byteLength, canonicalJson, codePoints, hasUrl, normalizeText, sha256Hex, worldHash } from './normalize.ts';

describe('normalizeText', () => {
  test('줄바꿈을 \\n 으로 맞추고 앞뒤 공백을 지운다', () => {
    expect(normalizeText('  가\r\n나\r다 \n')).toBe('가\n나\n다');
  });
  test('NFC 로 합친다', () => {
    expect(normalizeText('é')).toBe('é');
    expect(normalizeText('가')).toBe('가');
  });
});

describe('hasUrl', () => {
  test.each([
    'http://a', 'https://a.b/c', 'HTTPS://X', 'h t t p s : / / x', 'ｈｔｔｐｓ：／／ｘ', 'data:image/png;base64,AA', 'data:,hi', 'data:;base64,AA',
  ])('%s 는 URL 이다', text => expect(hasUrl(text)).toBe(true));
  test.each(['data: 이번 주 기록', 'https 를 쓴다', '정상 문장'])('%s 는 URL 이 아니다', text => expect(hasUrl(text)).toBe(false));
});

describe('글자·바이트 세기', () => {
  test('글자는 코드 포인트로 센다', () => {
    expect(codePoints('가😀a')).toBe(3);
  });
  test('바이트는 UTF-8 로 센다', () => {
    expect(byteLength('가a')).toBe(4);
  });
});

describe('canonicalJson', () => {
  test('객체 키를 정렬하고 배열 순서는 둔다', () => {
    expect(canonicalJson({ b: 1, a: [3, { d: 1, c: 2 }] })).toBe('{"a":[3,{"c":2,"d":1}],"b":1}');
  });
  test('undefined 칸은 JSON.stringify 처럼 뺀다', () => {
    expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
  });
});

describe('해시', () => {
  test('sha256 은 알려진 값과 같다', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  test('worldHash 는 키 순서와 무관하다', async () => {
    expect(await worldHash({ name: '가', npcs: [] })).toBe(await worldHash({ npcs: [], name: '가' }));
    expect(await worldHash({ name: '가' })).not.toBe(await worldHash({ name: '나' }));
  });
});

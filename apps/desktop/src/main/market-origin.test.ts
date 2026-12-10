import { describe, expect, test } from 'vitest';
import { resolveMarketOrigin } from './plugin-market.ts';

describe('resolveMarketOrigin', () => {
  test('빌드 때 고정한 값이 있으면 실행 환경 변수를 무시한다', () => {
    expect(resolveMarketOrigin('https://market.example.org', 'https://evil.example.com')).toBe('https://market.example.org');
  });

  test('고정 값이 없는 빌드는 실행 환경 변수를 쓴다', () => {
    expect(resolveMarketOrigin('', 'https://market.example.com/v1')).toBe('https://market.example.com');
    expect(resolveMarketOrigin(undefined, 'https://market.example.com')).toBe('https://market.example.com');
  });

  test('둘 다 없으면 로컬 동작(undefined)', () => {
    expect(resolveMarketOrigin('', undefined)).toBeUndefined();
  });

  test('https 가 아니면 거절한다', () => {
    expect(() => resolveMarketOrigin('http://market.example.org', undefined)).toThrow('OC_MARKET_ORIGIN must start with https://');
    expect(() => resolveMarketOrigin(undefined, 'http://127.0.0.1:8787')).toThrow('OC_MARKET_ORIGIN must start with https://');
  });
});

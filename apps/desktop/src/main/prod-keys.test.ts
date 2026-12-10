import { describe, expect, test } from 'vitest';
import { signerScope } from './prod-keys.ts';

describe('signerScope', () => {
  test('개발 빌드는 로컬 서버나 E2E 플래그에서 local-dev', () => {
    expect(signerScope('http://127.0.0.1:3000', undefined, false)).toBe('local-dev');
    expect(signerScope(undefined, '1', false)).toBe('local-dev');
    expect(signerScope('https://market.example.com', undefined, false)).toBe('prod');
  });
  test('배포 빌드는 어떤 환경에서도 prod', () => {
    expect(signerScope('http://127.0.0.1:3000', '1', true)).toBe('prod');
    expect(signerScope('http://localhost:1', undefined, true)).toBe('prod');
  });
});

import { Server } from 'node:net';
import { expect, test, vi } from 'vitest';
import { draftPreviewUrl } from './draft-preview-url.ts';

test('공개 미리보기 원점을 설정하면 인증과 초안 정보 없이 고정 경로만 돌려준다', () => {
  expect(draftPreviewUrl('https://market.example.test')).toBe('https://market.example.test/plugin-preview');
  expect(() => draftPreviewUrl('https://private@market.example.test')).toThrow();
});

test('기본 초안 QR은 네트워크 리스너를 열지 않는다', () => {
  const listen = vi.spyOn(Server.prototype, 'listen');
  try {
    expect(draftPreviewUrl()).toBeNull();
    expect(listen).not.toHaveBeenCalled();
  } finally { listen.mockRestore(); }
});

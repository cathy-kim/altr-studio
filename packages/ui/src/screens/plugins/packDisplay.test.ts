import type { PackSummary } from '@opencharacter/core/studio';
import { describe, expect, test } from 'vitest';
import { packStatus, packThumb } from './packDisplay.ts';

const base = { id: 'p', name: '작품', kind: 'story', rating: 'all', tags: [], characters: [] } as unknown as PackSummary;

describe('사이드바 작품 줄 데이터', () => {
  test('썸네일은 표지, 없으면 첫 인물 초상, 둘 다 없으면 비운다', () => {
    expect(packThumb({ ...base, coverPath: 'asset://cover.webp', characters: [{ id: 'a', name: '서하', portraitPath: 'asset://a.webp' }] })).toBe('asset://cover.webp');
    expect(packThumb({ ...base, characters: [{ id: 'a', name: '서하' }, { id: 'b', name: '도윤', portraitPath: 'asset://b.webp' }] })).toBe('asset://b.webp');
    expect(packThumb(base)).toBeUndefined();
  });
  test('상태는 작업 중 > 판매 중 > 초안 순서이고 아무것도 아니면 비운다', () => {
    const sold = { ...base, local: true, catalogPrice: { mode: 'free' } } as unknown as PackSummary;
    expect(packStatus(sold, true)).toBe('작업 중');
    expect(packStatus(sold)).toBe('판매 중');
    expect(packStatus({ ...base, local: true })).toBe('초안');
    expect(packStatus(base)).toBeUndefined();
  });
});

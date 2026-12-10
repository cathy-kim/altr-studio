import { expect, test, vi } from 'vitest';
import type { DraftInput, StudioEditor } from '@opencharacter/core/studio';
import { studioCreate, studioDraftInput } from './studio-create.ts';

test('홈 입력 한 줄과 종류로 초안 입력을 만든다', () => {
  const input = studioDraftInput({ text: '  비 오는 밤 책방에 찾아온 손님\n두 번째 줄  ', kind: 'story' });
  expect(input).toMatchObject({ kind: 'story', name: '비 오는 밤 책방에 찾아온 손님', persona: '비 오는 밤 책방에 찾아온 손님\n두 번째 줄', role: '비 오는 밤 책방에 찾아온 손님\n두 번째 줄' });
  expect(input.lore).toBe('');
  expect(input.genre.length).toBeGreaterThan(0);
});

test('이름은 40자로 자르고 공급자·등급을 넘긴다', () => {
  const input = studioDraftInput({ text: '가'.repeat(80), kind: 'character', provider: 'claude', rating: '15' });
  expect(input.name).toBe('가'.repeat(40));
  expect(input).toMatchObject({ provider: 'claude', rating: '15', kind: 'character' });
});

test('빈 입력·모르는 종류·너무 긴 입력은 거절한다', () => {
  expect(() => studioDraftInput({ text: '   ', kind: 'story' })).toThrow();
  expect(() => studioDraftInput({ text: '한 줄', kind: 'novel' as 'story' })).toThrow();
  expect(() => studioDraftInput({ text: '가'.repeat(8001), kind: 'story' })).toThrow();
});

test('studioCreate 는 편집기의 create 로 팩을 만들고 id 를 돌려준다', async () => {
  const create = vi.fn(async (_input: DraftInput) => 'pack-1');
  const editor = { create } as unknown as StudioEditor;
  expect(await studioCreate(editor, { text: '한 줄', kind: 'story' })).toBe('pack-1');
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ kind: 'story', name: '한 줄' }));
});

test('비주얼노벨은 이야기 종류에만 format vn 을 넘긴다', () => {
  expect(studioDraftInput({ text: '한 줄', kind: 'story', format: 'vn' })).toMatchObject({ kind: 'story', format: 'vn' });
  expect(studioDraftInput({ text: '한 줄', kind: 'character', format: 'vn' })).not.toHaveProperty('format');
});

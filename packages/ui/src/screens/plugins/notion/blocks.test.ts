import { expect, test } from 'vitest';
import { fromBlocks, insertAfter, mergeWithPrevious, moveBlock, readBlock, removeBlock, setKind, splitBlock, toBlocks, writeBlock } from './blocks.ts';

test('평문을 문단 블록으로 나누고 지문·소제목 표기를 되살린다', () => {
  const blocks = toBlocks('## 1장\n\n*비가 내린다.*\n\n어서 오십시오.', true);
  expect(blocks.map(b => [b.kind, b.text])).toEqual([['h', '1장'], ['act', '비가 내린다.'], ['p', '어서 오십시오.']]);
  expect(fromBlocks(blocks)).toBe('## 1장\n\n*비가 내린다.*\n\n어서 오십시오.');
});

test('소제목을 쓰지 않는 칸은 ## 를 글로 둔다', () => {
  expect(readBlock('## 제목', false)).toEqual({ kind: 'p', text: '## 제목' });
});

test('빈 글은 빈 블록 하나로 시작하고 빈 블록은 저장되지 않는다', () => {
  const blocks = toBlocks('');
  expect(blocks).toHaveLength(1);
  expect(fromBlocks(blocks)).toBe('');
  expect(writeBlock({ kind: 'act', text: '  ' })).toBe('');
});

test('지문 안의 별표는 지워 표기가 깨지지 않는다', () => {
  expect(writeBlock({ kind: 'act', text: '책을 *덮는다*' })).toBe('*책을 덮는다*');
});

test('Enter 로 커서 자리에서 나누고, 맨 앞 Backspace 로 다시 합친다', () => {
  const [first] = toBlocks('가나다라');
  const split = splitBlock([first!], first!.id, 2);
  expect(split.blocks.map(b => b.text)).toEqual(['가나', '다라']);
  const merged = mergeWithPrevious(split.blocks, split.focus)!;
  expect(merged.blocks.map(b => b.text)).toEqual(['가나다라']);
  expect(merged.caret).toBe(2);
  expect(mergeWithPrevious(merged.blocks, merged.focus)).toBeUndefined();
});

test('소제목을 나누면 뒤쪽은 글이 된다', () => {
  const [h] = toBlocks('## 제목', true);
  expect(splitBlock([h!], h!.id, 2).blocks.map(b => b.kind)).toEqual(['h', 'p']);
});

test('이동·삽입·삭제·종류 바꾸기', () => {
  let blocks = toBlocks('하나\n\n둘\n\n셋');
  blocks = moveBlock(blocks, blocks[2]!.id, -1);
  expect(blocks.map(b => b.text)).toEqual(['하나', '셋', '둘']);
  expect(moveBlock(blocks, blocks[0]!.id, -1)).toBe(blocks);
  const added = insertAfter(blocks, blocks[0]!.id, 'act', '지문');
  expect(fromBlocks(added.blocks)).toBe('하나\n\n*지문*\n\n셋\n\n둘');
  blocks = setKind(added.blocks, added.focus, 'p');
  expect(fromBlocks(removeBlock(blocks, blocks[0]!.id))).toBe('지문\n\n셋\n\n둘');
  const single = toBlocks('혼자');
  expect(fromBlocks(removeBlock(single, single[0]!.id))).toBe('');
});

import { beforeEach, describe, expect, test } from 'vitest';
import { setLocale } from '../../i18n/index.ts';
import { addBlockAfter, applyProposal, blocksText, commitBlocks, currentVersion, dropProposal, initialDoc, proposalsFromReply,
  readDoc, removeBlock, restoreVersion, setProposal, splitParagraphs, storedDoc, versionNote, writeDoc } from './session-docs.ts';

beforeEach(() => localStorage.clear());

describe('session-docs · 문단과 기록', () => {
  test('저장한 기록의 작업명은 다시 열 때의 언어로 표시된다', () => {
    const edited = applyProposal(setProposal(initialDoc('Rain'), 'b1', 'Sun'), 'b1');
    writeDoc('project', 'card', restoreVersion(edited, 1));
    const saved = readDoc('project', 'card', '');
    expect(saved.versions.map(v => v.note)).toEqual([{ kind: 'draft' }, { kind: 'proposal' }, { kind: 'restore', version: 1 }]);
    try {
      setLocale('en');
      expect(saved.versions.map(v => versionNote(v.note))).toEqual(['First draft', 'Applied AI suggestion', 'Restored v1']);
      setLocale('ja');
      expect(saved.versions.map(v => versionNote(v.note))).toEqual(['最初の下書き', 'AIの提案を適用', 'v1に復元']);
    } finally { setLocale('ko'); }
  });

  test('빈 줄로 문단을 나누고 첫 기록이 남는다', () => {
    const doc = initialDoc('첫째 문단.\n\n둘째 문단.\n\n\n셋째 문단.', 1000);
    expect(doc.blocks.map(block => block.text)).toEqual(['첫째 문단.', '둘째 문단.', '셋째 문단.']);
    expect(doc.versions).toHaveLength(1);
    expect(currentVersion(doc)).toBe(1);
    expect(blocksText(doc.blocks)).toBe('첫째 문단.\n\n둘째 문단.\n\n셋째 문단.');
    expect(splitParagraphs('  ')).toEqual([]);
  });

  test('글이 달라졌을 때만 새 버전을 남기고 최대 30개만 둔다', () => {
    let doc = initialDoc('가\n\n나', 1);
    doc = commitBlocks(doc, doc.blocks, '그대로', 2);
    expect(doc.versions).toHaveLength(1);
    for (let n = 0; n < 40; n += 1) doc = commitBlocks(doc, [{ id: 'b1', text: '고침 ' + n }, doc.blocks[1]!], '고침', 10 + n);
    expect(doc.versions).toHaveLength(30);
    expect(currentVersion(doc)).toBe(41);
  });

  test('문단을 넣고 빼도 id 는 겹치지 않고 마지막 문단은 비워 둘 수 있다', () => {
    const start = initialDoc('가');
    const { state, id } = addBlockAfter(start, 'b1', '나');
    expect(state.blocks.map(block => block.id)).toEqual(['b1', id]);
    const removed = removeBlock(removeBlock(state, 'b1'), id);
    expect(removed.blocks).toHaveLength(1);
    expect(removed.blocks[0]!.text).toBe('');
  });

  test('저장·읽기: 깨진 저장본은 결과 글에서 다시 시작한다', () => {
    const doc = commitBlocks(initialDoc('가'), [{ id: 'b1', text: '나' }], '고침');
    writeDoc('p1', 'card', doc);
    expect(storedDoc('p1', 'card')?.blocks[0]!.text).toBe('나');
    expect(storedDoc('p1', 'other')).toBeUndefined();
    localStorage.setItem('oc-studio-doc:p1:card', '{깨짐');
    expect(storedDoc('p1', 'card')).toBeUndefined();
    expect(readDoc('p1', 'card', '다').blocks[0]!.text).toBe('다');
  });

  test('이전 버전으로 되돌려도 기록은 지워지지 않고 새 버전으로 쌓인다', () => {
    let doc = initialDoc('처음');
    doc = commitBlocks(doc, [{ id: 'b1', text: '고침' }], '고침');
    doc = restoreVersion(doc, 1);
    expect(doc.blocks[0]!.text).toBe('처음');
    expect(doc.versions.map(version => version.n)).toEqual([1, 2, 3]);
    expect(restoreVersion(doc, 99)).toBe(doc);
  });
});

describe('session-docs · AI 제안', () => {
  test('제안은 적용하기 전까지 글을 바꾸지 않는다', () => {
    const doc = setProposal(initialDoc('원래 글'), 'b1', ' 새 글 ');
    expect(doc.proposals.b1).toBe('새 글');
    expect(doc.blocks[0]!.text).toBe('원래 글');
    expect(currentVersion(doc)).toBe(1);
    expect(setProposal(doc, '없는 문단', '무시')).toBe(doc);
  });

  test('적용하면 문단이 바뀌고 새 버전이 남으며, 버리면 아무것도 바뀌지 않는다', () => {
    const proposed = setProposal(initialDoc('원래 글'), 'b1', '새 글');
    const applied = applyProposal(proposed, 'b1');
    expect(applied.blocks[0]!.text).toBe('새 글');
    expect(applied.proposals).toEqual({});
    expect(currentVersion(applied)).toBe(2);
    const dropped = dropProposal(proposed, 'b1');
    expect(dropped.blocks[0]!.text).toBe('원래 글');
    expect(currentVersion(dropped)).toBe(1);
    expect(applyProposal(dropped, 'b1')).toBe(dropped);
  });

  test('답을 문단에 맞춘다: 한 문단이면 답 전체, 전체 문서는 문단 수가 같을 때만 문단마다', () => {
    expect(proposalsFromReply('고친 글', ['b1'])).toEqual({ matched: { b1: '고친 글' } });
    expect(proposalsFromReply('가\n\n나', ['b1', 'b2'])).toEqual({ matched: { b1: '가', b2: '나' } });
    expect(proposalsFromReply('가\n\n나\n\n다', ['b1', 'b2'])).toEqual({ matched: {}, whole: '가\n\n나\n\n다' });
    expect(proposalsFromReply('  ', ['b1'])).toEqual({ matched: {} });
  });
});

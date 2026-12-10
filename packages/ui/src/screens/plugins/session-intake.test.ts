import { beforeEach, describe, expect, test } from 'vitest';
import { STOP_LABELS } from '../../labels.ts';
import type { StudioReply } from './project-runs.ts';
import { intakeEdit } from './session-intake.ts';
import { initialDoc, storedDoc, writeDoc } from './session-docs.ts';

beforeEach(() => localStorage.clear());

const reply = (blocks: string[], status: string = STOP_LABELS.completed): StudioReply => ({ id: 'r2', goal: '고쳐 줘', result: '', scene: '', status, intent: { kind: 'edit-doc', card: 'doc:r1', blocks } });

describe('session-intake · 글 고치기 답이 갈 곳', () => {
  test('문단 하나를 고친 답은 제안으로 붙고 글은 그대로다', () => {
    writeDoc('p', 'doc:r1', initialDoc('가\n\n나'));
    expect(intakeEdit('p', reply(['b2']), '새 나')).toBe('proposed');
    const doc = storedDoc('p', 'doc:r1')!;
    expect(doc.proposals).toEqual({ b2: '새 나' });
    expect(doc.blocks.map(block => block.text)).toEqual(['가', '나']);
  });

  test('전체 문서 답은 문단 수가 맞으면 문단마다 제안으로, 안 맞으면 새 카드로 간다', () => {
    writeDoc('p', 'doc:r1', initialDoc('가\n\n나'));
    expect(intakeEdit('p', reply([]), '가2\n\n나2')).toBe('proposed');
    expect(intakeEdit('p', reply([]), '하나\n\n둘\n\n셋')).toBe('card');
  });

  test('실패한 실행·저장된 문서가 없는 경우·빈 답은 어디에도 붙지 않는다', () => {
    writeDoc('p', 'doc:r1', initialDoc('가'));
    expect(intakeEdit('p', reply(['b1'], STOP_LABELS.error), '새 글')).toBe('none');
    expect(intakeEdit('q', reply(['b1']), '새 글')).toBe('none');
    expect(intakeEdit('p', reply(['b1']), '  ')).toBe('none');
  });
});

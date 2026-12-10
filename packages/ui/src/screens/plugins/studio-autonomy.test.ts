import { afterEach, expect, test, vi } from 'vitest';
import { HISTORY_LIMIT, pushEntry, readAutonomy, rollback, undoFields, writeAutonomy, type AppliedEntry } from './studio-autonomy.ts';

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

test('자율 정도는 작품마다 기억하고 처음에는 바꾸기 전 확인이다', () => {
  expect(readAutonomy('a')).toBe('confirm');
  writeAutonomy('a', 'auto');
  expect(readAutonomy('a')).toBe('auto');
  expect(readAutonomy('b')).toBe('confirm');
});

test('저장소를 읽을 수 없으면 바꾸기 전 확인으로 둔다', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  expect(readAutonomy('a')).toBe('confirm');
});

test('되돌리기는 적용 뒤 손으로 고친 항목을 남긴다', () => {
  const now = { speech: '손으로 고친 말투', persona: '적용된 페르소나' };
  const result = undoFields(now, { speech: '원래 말투', persona: '원래 페르소나' }, { speech: '제안 말투', persona: '적용된 페르소나' });
  expect(result.restore).toEqual({ persona: '원래 페르소나' });
  expect(result.kept).toEqual(['speech']);
});

type C = { speech: string; greeting: string };
const entry = (id: number, before: Partial<C>, after: Partial<C>, source: unknown = id): AppliedEntry<C> => ({ id, at: id, fields: Object.keys(after) as (keyof C)[], before, after, source });

test('같은 제안에서 이어 넣은 칸은 기록 한 건으로 합치고 20건을 넘기면 오래된 건을 버린다', () => {
  const source = {};
  const merged = pushEntry([entry(1, { speech: 'a' }, { speech: 'b' }, source)], { ...entry(1, { greeting: 'x' }, { greeting: 'y' }, source), at: 2 });
  expect(pushEntry(merged, entry(2, { speech: 'b' }, { speech: 'c' }, source))).toHaveLength(2);
  expect(merged).toHaveLength(1);
  expect(merged[0]?.before).toEqual({ speech: 'a', greeting: 'x' });
  let list: AppliedEntry<C>[] = [];
  for (let i = 0; i < HISTORY_LIMIT + 3; i++) list = pushEntry(list, entry(i, { speech: String(i) }, { speech: String(i + 1) }));
  expect(list).toHaveLength(HISTORY_LIMIT);
  expect(list[0]?.id).toBe(3);
});

test('여러 건을 최신부터 되돌리고 손으로 고친 칸은 남긴다', () => {
  const entries = [entry(1, { speech: '원래' }, { speech: '1차' }), entry(2, { speech: '1차', greeting: '인사' }, { speech: '2차', greeting: '새 인사' })];
  expect(rollback({ speech: '2차', greeting: '새 인사' }, entries).restore).toEqual({ speech: '원래', greeting: '인사' });
  const edited = rollback({ speech: '2차', greeting: '손으로 고침' }, entries);
  expect(edited.restore).toEqual({ speech: '원래' });
  expect(edited.kept).toEqual(['greeting']);
});

test('손으로 고친 뒤 다른 제안을 넣고 처음으로 돌아가면 그 칸은 손으로 고친 값에서 멈추고 그렇게 알린다', () => {
  const entries = [entry(1, { speech: 'x' }, { speech: 'y' }), entry(2, { speech: 'h' }, { speech: 'z' })];
  const result = rollback({ speech: 'z', greeting: '' }, entries);
  expect(result.restore).toEqual({ speech: 'h' });
  expect(result.kept).toEqual(['speech']);
});

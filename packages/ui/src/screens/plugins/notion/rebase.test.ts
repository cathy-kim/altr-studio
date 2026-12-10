import { expect, test } from 'vitest';
import { rebase } from './rebase.ts';

const lore = (id: string, content: string, keys = [id]) => ({ id, keys, content });

test('고치지 않았으면 내려온 값을, 내려온 값이 그대로면 내 값을 쓴다', () => {
  const base = [lore('a', '처음')], incoming = [lore('a', '저장됨')], local = [lore('a', '내 입력')];
  expect(rebase(base, base, incoming)).toEqual(incoming);
  expect(rebase(base, local, base)).toEqual(local);
});

test('쓰는 중인 반쪽 새 항목은 늦게 내려온 로어 위에 그대로 남는다', () => {
  const base = [lore('a', '처음')], incoming = [lore('a', '앞 편집기가 저장')];
  const half = { id: 'new', keys: ['한양'], content: '' };
  expect(rebase(base, [...base, half], incoming)).toEqual([lore('a', '앞 편집기가 저장'), half]);
});

test('같은 항목의 다른 칸은 합치고, 같은 칸을 다르게 고쳤으면 충돌이다', () => {
  const base = [{ id: 's', name: '서하', speech: '존댓말', scenario: '' }];
  const incoming = [{ ...base[0]!, speech: '반말' }];
  expect(rebase(base, [{ ...base[0]!, scenario: '비 오는 저녁' }], incoming)).toEqual([{ id: 's', name: '서하', speech: '반말', scenario: '비 오는 저녁' }]);
  expect(rebase(base, [{ ...base[0]!, speech: '사투리' }], incoming)).toBeUndefined();
});

test('내가 지운 항목은 그사이 안 바뀌었으면 지우고, 바뀌었거나 그사이 지워진 항목을 내가 고쳤으면 충돌이다', () => {
  const base = [lore('a', '1'), lore('b', '2')];
  expect(rebase(base, [lore('a', '1')], [lore('a', '1'), lore('b', '2'), lore('c', '3')])).toEqual([lore('a', '1'), lore('c', '3')]);
  expect(rebase(base, [lore('a', '1')], [lore('a', '1'), lore('b', '바뀜')])).toBeUndefined();
  expect(rebase(base, [lore('a', '1'), lore('b', '내가 고침')], [lore('a', '1')])).toBeUndefined();
});

test('객체의 빈 칸 추가·삭제도 칸별로 맞춘다', () => {
  const base = { title: '책방', note: undefined as string | undefined };
  expect(rebase(base, { ...base, note: '메모' }, { ...base, title: '비 오는 책방' })).toEqual({ title: '비 오는 책방', note: '메모' });
});

test('내가 옮긴 순서는 남고, 양쪽이 다 옮겼으면 충돌이다', () => {
  const base = [lore('a', '1'), lore('b', '2'), lore('c', '3')];
  expect(rebase(base, [lore('b', '2'), lore('a', '1'), lore('c', '3')], [lore('a', '1'), lore('b', '2'), lore('c', '바뀜'), lore('d', '4')]))
    .toEqual([lore('b', '2'), lore('a', '1'), lore('c', '바뀜'), lore('d', '4')]);
  expect(rebase(base, [lore('b', '2'), lore('a', '1'), lore('c', '3')], [lore('c', '3'), lore('a', '1'), lore('b', '2')])).toBeUndefined();
  const inserted = lore('x', '새');
  expect(rebase(base, [lore('a', '1'), inserted, lore('b', '2'), lore('c', '3')], [lore('a', '1'), lore('b', '바뀜'), lore('c', '3')]))
    .toEqual([lore('a', '1'), lore('b', '바뀜'), lore('c', '3'), inserted]);
});

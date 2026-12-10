import { expect, test } from 'vitest';
import { SEOHA } from '../../studio-testing.ts';
import { publishWarnings } from './publish-checks.ts';

const episode = (id: string, goal: string) => ({ id, title: id + '화', goal, advanceWhen: '다음' });

test('설명이 공백을 빼고 10자 미만인 회차만 경고하고 10자는 통과한다', () => {
  const story = { variables: [], episodes: [episode('a', '가'.repeat(9)), episode('b', '가'.repeat(10)), episode('c', '  ' + '가'.repeat(9) + '  ')] };
  expect(publishWarnings({ ...SEOHA, story })).toEqual([
    { id: 'a', text: 'a화 설명이 짧습니다.' },
    { id: 'c', text: 'c화 설명이 짧습니다.' },
  ]);
});

test('스토리가 없는 팩은 경고가 없다', () => {
  const { story: _story, ...pack } = SEOHA;
  expect(publishWarnings(pack)).toEqual([]);
});

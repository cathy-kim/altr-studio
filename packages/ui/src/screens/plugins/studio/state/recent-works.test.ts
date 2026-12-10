import { afterEach, describe, expect, test } from 'vitest';
import { byRecent, readRecentWorks, touchRecentWork, workToOpen, workToRecord } from './recent-works.ts';

afterEach(() => { localStorage.clear(); });

describe('최근 작품 순서', () => {
  test('연 작품이 맨 앞에 오고, 같은 작품을 다시 열면 중복 없이 앞으로 옮긴다', () => {
    touchRecentWork('a');
    touchRecentWork('b');
    touchRecentWork('a');
    expect(readRecentWorks()).toEqual(['a', 'b']);
  });

  test('기록은 최근 20개까지만 둔다', () => {
    for (let i = 0; i < 25; i++) touchRecentWork('w' + i);
    const recent = readRecentWorks();
    expect(recent).toHaveLength(20);
    expect(recent[0]).toBe('w24');
    expect(recent).not.toContain('w4');
  });

  test('목록은 최근 연 순서가 앞이고, 연 적 없는 작품은 원래 순서 그대로 뒤에 온다', () => {
    const works = ['a', 'b', 'c', 'd'].map(id => ({ id }));
    expect(byRecent(works, ['d', 'gone', 'b']).map(w => w.id)).toEqual(['d', 'b', 'a', 'c']);
    expect(byRecent(works, []).map(w => w.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  test('저장된 값이 망가져 있으면 빈 기록으로 본다', () => {
    localStorage.setItem('oc-studio-recent-works', '{oops');
    expect(readRecentWorks()).toEqual([]);
    localStorage.setItem('oc-studio-recent-works', JSON.stringify(['a', 3, null, 'b']));
    expect(readRecentWorks()).toEqual(['a', 'b']);
  });
});

describe('packId 없이 열 때 고르는 작품', () => {
  const works = ['alpha', 'bravo', 'charlie'].map(id => ({ id }));

  test('경로에 packId 가 없으면 폴더 이름 순 첫 작품이 아니라 최근 연 작품을 연다', () => {
    expect(workToOpen(undefined, works, ['charlie', 'alpha'])).toBe('charlie');
    // 기록에 남은 작품이 지워졌으면 그다음 최근 작품을 연다.
    expect(workToOpen(undefined, works, ['gone', 'bravo'])).toBe('bravo');
  });

  test('연 적이 없으면 목록 첫 작품, 경로에 packId 가 있으면 그 작품, 목록이 아직 없거나 비었으면 없다', () => {
    expect(workToOpen(undefined, works, [])).toBe('alpha');
    expect(workToOpen('bravo', works, ['charlie'])).toBe('bravo');
    expect(workToOpen(undefined, undefined, ['charlie'])).toBeUndefined();
    expect(workToOpen(undefined, null, ['charlie'])).toBeUndefined();
    expect(workToOpen(undefined, [], ['charlie'])).toBeUndefined();
  });
});

describe('최근 작품으로 적는 조건', () => {
  const works = ['alpha', 'bravo'].map(id => ({ id }));
  const work = { home: false, section: false };

  test('홈 화면은 packId 가 있어도 적지 않는다', () => {
    expect(workToRecord({ home: true, section: false }, 'bravo', works, [])).toBeUndefined();
    expect(workToRecord({ home: true, section: false }, undefined, works, ['bravo'])).toBeUndefined();
  });

  test('section 화면(판매·스킬 등 작품 밖 화면)은 packId 가 있어도 적지 않는다', () => {
    expect(workToRecord({ home: false, section: true }, 'bravo', works, [])).toBeUndefined();
    expect(workToRecord({ home: false, section: true }, undefined, works, ['bravo'])).toBeUndefined();
  });

  test('작품 화면은 연 작품을 적는다: packId 가 있으면 그 작품, 없으면 최근 연 작품', () => {
    expect(workToRecord(work, 'alpha', works, ['bravo'])).toBe('alpha');
    expect(workToRecord(work, undefined, works, ['bravo'])).toBe('bravo');
    expect(workToRecord(work, undefined, undefined, ['bravo'])).toBeUndefined();
  });
});

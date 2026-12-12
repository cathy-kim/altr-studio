import type { WorkspaceActivity, WorkspaceMember, WorkspaceWork } from '@opencharacter/core/studio';
import { expect, test } from 'vitest';
import { NO_FILTER, assigneesOf, byAssignee, filterWorks, isLastAdmin, lastEditors, markWsOnboarded, statusCounts, visibilityOf, wsOnboarded } from './team-model.ts';

const work = (workId: string, title: string, updatedAt: number, extra: Partial<WorkspaceWork> = {}): WorkspaceWork => ({
  workId, packId: 'p-' + workId, title, access: 'edit', revision: 1, owner: 'o', updatedAt,
  visibility: 'workspace', manage: false, link: false, status: 'draft', assignee: null, ...extra,
});
const works = [
  work('a', '나비', 300, { status: 'review', assignee: { id: 'u1', name: '지은' } }),
  work('b', '가람', 100, { status: 'published', assignee: { id: 'u2', name: '민호' } }),
  work('c', '다솜', 200),
];

test('기본은 최근 수정 순, 제목 순으로 바꿀 수 있다', () => {
  expect(filterWorks(works, NO_FILTER).map(w => w.workId)).toEqual(['a', 'c', 'b']);
  expect(filterWorks(works, { ...NO_FILTER, sort: 'title' }).map(w => w.title)).toEqual(['가람', '나비', '다솜']);
});

test('담당자·상태로 거르고, 상태 탭 개수는 담당자 거르기를 따른다', () => {
  expect(filterWorks(works, { ...NO_FILTER, status: 'review' }).map(w => w.workId)).toEqual(['a']);
  expect(filterWorks(works, { ...NO_FILTER, assignee: 'none' }).map(w => w.workId)).toEqual(['c']);
  expect(filterWorks(works, { ...NO_FILTER, assignee: 'u2', status: 'draft' })).toEqual([]);
  expect(statusCounts(works)).toEqual({ all: 3, draft: 1, review: 1, published: 1 });
  expect(statusCounts(byAssignee(works, 'u1'))).toEqual({ all: 1, draft: 0, review: 1, published: 0 });
  expect(assigneesOf(works)).toEqual([{ id: 'u2', name: '민호' }, { id: 'u1', name: '지은' }]);
});

test('공개 범위: 링크가 켜지면 링크, 아니면 팀·비공개', () => {
  expect(visibilityOf({ visibility: 'members', link: true })).toBe('link');
  expect(visibilityOf({ visibility: 'workspace', link: false })).toBe('workspace');
  expect(visibilityOf({ visibility: 'members', link: false })).toBe('members');
});

test('최근 수정한 사람은 그 작품의 가장 최근 저장 기록이다', () => {
  const activity: WorkspaceActivity[] = [
    { id: '1', workId: 'a', actor: '지은', kind: 'work_saved', detail: {}, at: 10 },
    { id: '2', workId: 'a', actor: '민호', kind: 'work_saved', detail: {}, at: 20 },
    { id: '3', workId: 'c', actor: '민아', kind: 'work_assignee', detail: {}, at: 30 },
  ];
  expect([...lastEditors(activity)]).toEqual([['a', '민호']]);
});

test('마지막 관리자 판별(초대 행은 세지 않는다)', () => {
  const members: WorkspaceMember[] = [
    { kind: 'member', id: 'me', name: '민아', role: 'admin' }, { kind: 'member', id: 'u1', name: '지은', role: 'edit' },
    { kind: 'invite', id: 'i1', name: 'x@y.z', role: 'admin' },
  ];
  expect(isLastAdmin(members, 'me')).toBe(true);
  expect(isLastAdmin(members, 'u1')).toBe(false);
  expect(isLastAdmin([...members, { kind: 'member', id: 'u2', name: '민호', role: 'admin' }], 'me')).toBe(false);
});

test('첫 방문 표시는 워크스페이스마다 altr-ws-onboarded:<id> 로 남는다', () => {
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
  expect(wsOnboarded(storage, 'ws1')).toBe(false);
  markWsOnboarded(storage, 'ws1');
  expect(data.get('altr-ws-onboarded:ws1')).toBe('1');
  expect(wsOnboarded(storage, 'ws1')).toBe(true);
  expect(wsOnboarded(storage, 'ws2')).toBe(false);
});

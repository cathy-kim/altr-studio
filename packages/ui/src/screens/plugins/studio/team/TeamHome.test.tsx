import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { TeamHome } from './TeamHome.tsx';
import { NOW, TEAM, WORKS, fakeWorkspaceApi } from './team-testing.ts';

const rows = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-studio="ws-work"]')].map(row => row.dataset.row);
const sel = (container: HTMLElement, name: string) => container.querySelector<HTMLElement>('[data-studio="' + name + '"]');

function renderHome(api = fakeWorkspaceApi(), team = TEAM) {
  const handlers = { onOpenWork: vi.fn(), onCreate: vi.fn(), onSettings: vi.fn() };
  const view = render(<TeamHome api={api} workspace={team} localWorks={[]} now={NOW} {...handlers} />);
  return { ...view, ...handlers, api };
}

test('읽는 동안 스켈레톤 행 3개, 다 읽으면 최근 수정 순 표', async () => {
  const { container } = renderHome();
  expect(container.querySelectorAll('[data-studio="ws-loading"] > *')).toHaveLength(3);
  await waitFor(() => expect(rows(container)).toEqual(['a', 'c', 'b']));
  expect(screen.getByRole('heading', { name: 'BRND 작가팀' })).toBeInTheDocument();
});

test('상태 탭(개수)·담당자로 거르고, 결과가 없으면 필터 지우기', async () => {
  const { container } = renderHome();
  await waitFor(() => expect(rows(container)).toHaveLength(3));
  const review = container.querySelector<HTMLElement>('[data-studio="ws-filter-status"][data-value="review"]')!;
  expect(review).toHaveTextContent('1');
  await userEvent.click(review);
  expect(rows(container)).toEqual(['a']);
  await userEvent.selectOptions(sel(container, 'ws-filter-assignee')!, 'none');
  expect(rows(container)).toEqual([]);
  expect(sel(container, 'ws-filter-none')).not.toBeNull();
  await userEvent.click(sel(container, 'ws-filter-clear')!);
  expect(rows(container)).toEqual(['a', 'c', 'b']);
});

test('제목 순 정렬', async () => {
  const { container } = renderHome();
  await waitFor(() => expect(rows(container)).toHaveLength(3));
  await userEvent.selectOptions(sel(container, 'ws-sort')!, 'title');
  expect(rows(container)).toEqual(['b', 'a', 'c']);
});

test('관리자는 담당자·상태를 바꾼다(마켓 게시는 손으로 못 바꾼다)', async () => {
  const api = fakeWorkspaceApi();
  const setWork = vi.spyOn(api, 'setWork');
  const { container } = renderHome(api);
  await waitFor(() => expect(rows(container)).toHaveLength(3));
  const row = container.querySelector<HTMLElement>('[data-studio="ws-work"][data-row="c"]')!;
  await userEvent.selectOptions(within(row).getByRole('combobox', { name: /담당자/ }), 'u1');
  expect(setWork).toHaveBeenCalledWith('ws1', 'c', { assigneeAccountId: 'u1' });
  await userEvent.selectOptions(within(row).getByRole('combobox', { name: /상태/ }), 'review');
  expect(setWork).toHaveBeenCalledWith('ws1', 'c', { status: 'review' });
  const published = container.querySelector<HTMLElement>('[data-studio="ws-work"][data-row="b"]')!;
  expect(within(published).queryByRole('combobox', { name: /상태/ })).toBeNull();
  expect(within(published).getByText('마켓 게시')).toBeInTheDocument();
});

test('관리자가 아니면 담당자·상태를 바꿀 수 없고 초대 배너도 없다', async () => {
  const api = fakeWorkspaceApi({ team: { ...TEAM, role: 'edit' } });
  const { container } = renderHome(api, { ...TEAM, role: 'edit' });
  await waitFor(() => expect(rows(container)).toHaveLength(3));
  expect(container.querySelector('[data-studio="ws-assignee"]')).toBeNull();
  expect(container.querySelector('[data-studio="ws-status"]')).toBeNull();
  expect(container.querySelectorAll('[data-studio="ws-assignee-text"]')).toHaveLength(3);
  expect(sel(container, 'ws-pending-manage')).toBeNull();
});

test('관리자에게 초대 대기 배너, 누르면 설정으로', async () => {
  const { container, onSettings } = renderHome();
  await waitFor(() => expect(sel(container, 'ws-pending-manage')).not.toBeNull());
  expect(screen.getByText('초대 메일 1통이 수락을 기다려요')).toBeInTheDocument();
  await userEvent.click(sel(container, 'ws-pending-manage')!);
  expect(onSettings).toHaveBeenCalledOnce();
});

test('공개 범위 칸: 팀 이름·링크가 있는 사람, 작품을 누르면 그 팩을 연다', async () => {
  const { container, onOpenWork } = renderHome();
  await waitFor(() => expect(rows(container)).toHaveLength(3));
  const scopes = [...container.querySelectorAll<HTMLElement>('td[data-col="visibility"] span')].map(span => span.textContent);
  expect(scopes).toEqual(['BRND 작가팀', 'BRND 작가팀', '링크가 있는 사람']);
  await userEvent.click(within(container.querySelector<HTMLElement>('[data-row="a"]')!).getByRole('button', { name: '나비' }));
  expect(onOpenWork).toHaveBeenCalledWith('p-a');
});

test('빈 상태: 내 작품 가져오기가 1차 버튼', async () => {
  const { container } = renderHome(fakeWorkspaceApi({ works: [] }));
  await waitFor(() => expect(screen.getByText('아직 팀 작품이 없어요')).toBeInTheDocument());
  expect(sel(container, 'ws-empty-import')).toHaveAttribute('data-variant', 'accent');
  expect(rows(container)).toEqual([]);
});

test('오류: 알림과 다시 시도', async () => {
  const api = fakeWorkspaceApi();
  const works = vi.spyOn(api, 'works').mockRejectedValueOnce(new Error('offline'));
  const { container } = renderHome(api);
  await waitFor(() => expect(sel(container, 'ws-retry')).not.toBeNull());
  expect(screen.getByRole('alert')).toHaveTextContent('팀 작품을 불러오지 못했어요');
  await userEvent.click(sel(container, 'ws-retry')!);
  await waitFor(() => expect(rows(container)).toHaveLength(3));
  expect(works).toHaveBeenCalledTimes(2);
  expect(WORKS).toHaveLength(3);
});

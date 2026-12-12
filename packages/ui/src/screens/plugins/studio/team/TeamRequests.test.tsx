import type { StudioWorkspaceApi, WorkEditRequest } from '@opencharacter/core/studio';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { TeamSettings } from './TeamSettings.tsx';
import { NOW, TEAM, WORKS, fakeWorkspaceApi, teamWork } from './team-testing.ts';

// 설정·멤버의 요청 칸: 대기 중 편집 권한·마켓 올리기 요청을 보고 허락·거절한다. 작품 a(나비)는 내가 소유자, b(가람)·c(다솜)는 아니다(team-testing WORKS).
const sel = (name: string) => document.querySelector<HTMLElement>('[data-studio="' + name + '"]');
const request = (id: string, workId: string, kind: 'edit' | 'publish', extra: Partial<WorkEditRequest> = {}): WorkEditRequest =>
  ({ id, workId, requester: '지은', kind, status: 'pending', createdAt: NOW - 60_000, ...extra });
const row = (id: string) => document.querySelector<HTMLElement>('[data-studio="ws-request"][data-row="' + id + '"]')!;
const approve = (id: string, name: string) => within(row(id)).getByRole('button', { name: new RegExp('^' + name + '님의 .+ 요청 허락') });

function setup(requests: WorkEditRequest[], options: { role?: 'admin' | 'edit'; works?: typeof WORKS } = {}) {
  const state = { list: requests };
  const base = fakeWorkspaceApi(options.works ? { works: options.works } : {});
  const api: StudioWorkspaceApi = { ...base, requests: vi.fn(async () => state.list) };
  const decide = vi.spyOn(api, 'decide').mockImplementation(async (_id: string, requestId: string, decision: 'approve' | 'decline') =>
    ({ ...state.list.find(item => item.id === requestId)!, status: decision === 'approve' ? 'approved' as const : 'declined' as const }));
  const get = vi.spyOn(api, 'get');
  const onOpenWork = vi.fn();
  const onChanged = vi.fn();
  render(<TeamSettings api={api} workspace={{ ...TEAM, role: options.role ?? 'admin' }} now={NOW} onBack={vi.fn()} onChanged={onChanged} onLeft={vi.fn()} onOpenWork={onOpenWork} />);
  return { api, decide, get, onOpenWork, onChanged, state };
}

test('대기 중인 요청이 0개면(처리된 요청만 있어도) 요청 칸을 그리지 않는다', async () => {
  setup([request('r0', 'a', 'edit', { status: 'approved', decidedAt: NOW })]);
  await waitFor(() => expect(sel('ws-member')).not.toBeNull());
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(sel('ws-requests')).toBeNull();
});

test('편집 요청: 관리자는 기본 "이 작품만 편집" 으로 허락하고, 팀 역할 올리기를 고르면 grant workspace 로 보내 멤버와 사이드바를 다시 읽는다', async () => {
  const s = setup([request('r1', 'b', 'edit'), request('r2', 'c', 'edit', { requester: '민호' })]);
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  expect(sel('ws-requests')).toHaveTextContent('요청 2');
  // 결정 열 머리글은 화면에서 숨기고 읽기 도구에만 둔다.
  expect(screen.getByRole('columnheader', { name: '결정' }).querySelector('.sr-only')).not.toBeNull();
  const grant = within(row('r1')).getByRole('combobox', { name: '지은님에게 허락할 범위 (가람)' });
  expect(grant).toHaveValue('work');
  await userEvent.click(within(row('r1')).getByRole('button', { name: '지은님의 편집 권한 요청 허락 (가람)' }));
  expect(s.decide).toHaveBeenCalledWith('ws1', 'r1', 'approve', 'work');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('지은님의 요청을 허락했어요'));
  // 누른 행이 사라지면 포커스는 결과 안내로 간다.
  expect(sel('ws-note')).toHaveFocus();
  expect(document.querySelector('[data-studio="ws-request"][data-row="r1"]')).toBeNull();
  expect(s.onChanged).not.toHaveBeenCalled();
  const calls = s.get.mock.calls.length;
  await userEvent.selectOptions(within(row('r2')).getByRole('combobox'), 'workspace');
  await userEvent.click(approve('r2', '민호'));
  expect(s.decide).toHaveBeenLastCalledWith('ws1', 'r2', 'approve', 'workspace');
  await waitFor(() => expect(s.get.mock.calls.length).toBeGreaterThan(calls));
  expect(s.onChanged).toHaveBeenCalledOnce();
});

test('편집 요청: 비공개(members) 작품이면 관리자에게도 "팀 역할을 편집으로" 를 보이지 않고 이 작품만 허락한다', async () => {
  const s = setup([request('r1', 'b', 'edit')], { works: [teamWork('b', '가람', NOW, { visibility: 'members' })] });
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  expect(within(row('r1')).queryByRole('combobox')).toBeNull();
  await userEvent.click(approve('r1', '지은'));
  expect(s.decide).toHaveBeenCalledWith('ws1', 'r1', 'approve', 'work');
});

test('편집 요청: 관리자가 아닌 작품 소유자는 범위 선택 없이(이 작품만) 허락한다', async () => {
  const s = setup([request('r1', 'a', 'edit')], { role: 'edit' });
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  expect(within(row('r1')).queryByRole('combobox')).toBeNull();
  await userEvent.click(approve('r1', '지은'));
  expect(s.decide).toHaveBeenCalledWith('ws1', 'r1', 'approve');
});

test('올리기 요청: 소유자가 아니면 결정 버튼 대신 "작품 소유자가 결정해요" 만 보인다(관리자여도)', async () => {
  setup([request('r1', 'b', 'publish')]);
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  expect(within(row('r1')).getByText('작품 소유자가 결정해요')).toBeInTheDocument();
  expect(within(row('r1')).queryByRole('button')).toBeNull();
});

test('올리기 요청: 소유자가 허락하면 게시하지 않고 올리기 안내와 작품 열기를 보인다', async () => {
  const s = setup([request('r1', 'a', 'publish')], { role: 'edit' });
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  expect(within(row('r1')).getByText('마켓 올리기')).toBeInTheDocument();
  await userEvent.click(within(row('r1')).getByRole('button', { name: '지은님의 마켓 올리기 요청 허락 (나비)' }));
  expect(s.decide).toHaveBeenCalledWith('ws1', 'r1', 'approve');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('나비 올리기를 허락했어요. 올리기에서 심사를 거쳐 게시해요.'));
  await userEvent.click(sel('ws-request-open')!);
  expect(s.onOpenWork).toHaveBeenCalledWith('p-a');
});

test('거절하면 요청이 빠지고 거절 안내가 보인다', async () => {
  const s = setup([request('r1', 'a', 'publish')]);
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  await userEvent.click(within(row('r1')).getByRole('button', { name: '지은님의 마켓 올리기 요청 거절 (나비)' }));
  expect(s.decide).toHaveBeenCalledWith('ws1', 'r1', 'decline');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('지은님의 요청을 거절했어요'));
  expect(document.querySelector('[data-studio="ws-request"]')).toBeNull();
});

test('결정이 실패하면 오류를 보이고 목록을 다시 읽어 요청은 남는다', async () => {
  const s = setup([request('r1', 'a', 'edit')]);
  s.decide.mockRejectedValueOnce(new Error('서버에 연결하지 못했어요'));
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  const reads = vi.mocked(s.api.requests).mock.calls.length;
  await userEvent.click(approve('r1', '지은'));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('서버에 연결하지 못했어요'));
  expect(vi.mocked(s.api.requests).mock.calls.length).toBeGreaterThan(reads);
  expect(approve('r1', '지은')).toBeEnabled();
});

test('권한 거절(share_owner_only)은 서버 접두어 대신 코드별 문구를 보인다', async () => {
  const s = setup([request('r1', 'a', 'publish')]);
  s.decide.mockRejectedValueOnce(new Error('마켓 요청 실패 (HTTP 403: forbidden) [share_owner_only]'));
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  await userEvent.click(approve('r1', '지은'));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('작품 소유자만 결정할 수 있어요'));
  expect(screen.getByRole('alert')).not.toHaveTextContent('HTTP');
});

test('남이 먼저 결정한 요청(404 not_found)은 "이미 처리된 요청이에요" 를 보이고 다시 읽은 목록으로 맞춘다', async () => {
  const s = setup([request('r1', 'a', 'edit'), request('r2', 'a', 'publish', { requester: '민호' })]);
  s.decide.mockImplementationOnce(async () => {
    s.state.list = [s.state.list[1]!];
    throw new Error('마켓 요청 실패 (HTTP 404: not found) [not_found]');
  });
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  await userEvent.click(approve('r1', '지은'));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('이미 처리된 요청이에요'));
  await waitFor(() => expect(document.querySelector('[data-studio="ws-request"][data-row="r1"]')).toBeNull());
  expect(row('r2')).not.toBeNull();
});

test('두 번 눌러도 결정은 한 번만 보낸다', async () => {
  const s = setup([request('r1', 'a', 'edit')]);
  let finish: () => void = () => undefined;
  s.decide.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ ...request('r1', 'a', 'edit'), status: 'approved' }); }));
  await waitFor(() => expect(sel('ws-requests')).not.toBeNull());
  const button = approve('r1', '지은');
  await userEvent.click(button);
  await userEvent.click(button);
  expect(s.decide).toHaveBeenCalledOnce();
  finish();
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('지은님의 요청을 허락했어요'));
});

test('요청을 읽지 못하면 조용히 숨기지 않고 오류와 다시 시도를 보인다', async () => {
  const s = setup([request('r1', 'a', 'edit')]);
  const reads = vi.mocked(s.api.requests);
  reads.mockRejectedValueOnce(new Error('offline'));
  await waitFor(() => expect(sel('ws-requests-error')).toHaveTextContent('요청을 불러오지 못했어요'));
  await userEvent.click(sel('ws-requests-retry')!);
  await waitFor(() => expect(row('r1')).not.toBeNull());
});

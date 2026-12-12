import type { PluginApi } from '@opencharacter/core/studio';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { StudioContext } from '../../../../studio-context.ts';
import { createStudioStore, pluginsRoute } from '../../../../studio-store.ts';
import { studioHost } from '../../../../studio-testing.ts';
import { HomeSidebar } from '../home/HomeSidebar.tsx';
import { TeamHome } from './TeamHome.tsx';
import { TeamSection } from './TeamSection.tsx';
import { TeamSettings } from './TeamSettings.tsx';
import { NOW, TEAM, fakeWorkspaceApi } from './team-testing.ts';

const sel = (name: string) => document.querySelector<HTMLElement>('[data-studio="' + name + '"]');
function context(workspace: ReturnType<typeof fakeWorkspaceApi>, studioView: 'home' | 'team' = 'home') {
  const store = createStudioStore({ name: 'plugins', view: 'studio', studioView });
  return { store, value: { store, engine: studioHost({ packs: [] }), pluginApi: { workspace } as unknown as PluginApi } };
}

test('지금 작업공간을 적지 못하면 옮기지 않고 오류를 알린다', async () => {
  const api = fakeWorkspaceApi();
  vi.spyOn(api, 'setCurrent').mockRejectedValueOnce(new Error('디스크에 쓰지 못했어요'));
  const { store, value } = context(api);
  render(<StudioContext.Provider value={value}><HomeSidebar works={[]} onOpenWork={vi.fn()} onReplay={vi.fn()} /></StudioContext.Provider>);
  await waitFor(() => expect(sel('ws-switch-open')).not.toBeNull());
  await userEvent.click(sel('ws-switch-open')!);
  await userEvent.click(document.querySelector<HTMLElement>('[data-studio="ws-pick"][data-workspace=""]')!);
  await waitFor(() => expect(sel('ws-switch-error')).toHaveTextContent('작업공간을 바꾸지 못했어요.'));
  expect(pluginsRoute(store.getState().route)?.studioView).toBe('home');
});

test('팀 홈은 작업공간을 읽는 동안 "팀 없음" 대신 스켈레톤을 보인다', async () => {
  const api = fakeWorkspaceApi();
  let open: (on: boolean) => void = () => undefined;
  api.enabled = () => new Promise(resolve => { open = resolve; });
  const { value } = context(api, 'team');
  render(<StudioContext.Provider value={value}><TeamSection works={[]} onOpenWork={vi.fn()} onCreate={vi.fn()} storage={null} /></StudioContext.Provider>);
  expect(sel('ws-loading')).not.toBeNull();
  expect(screen.queryByText('팀 작업공간을 열 수 없어요')).toBeNull();
  open(true);
  await waitFor(() => expect(sel('ws-home')).not.toBeNull());
});

test('보기만 멤버에게는 가져오기·새 작품 단추가 없다', async () => {
  const viewer = { ...TEAM, role: 'view' as const };
  render(<TeamHome api={fakeWorkspaceApi({ team: viewer, works: [] })} workspace={viewer} localWorks={[]} now={NOW} onOpenWork={vi.fn()} onCreate={vi.fn()} onSettings={vi.fn()} />);
  await waitFor(() => expect(screen.getByText('아직 팀 작품이 없어요')).toBeInTheDocument());
  expect(sel('ws-import-open')).toBeNull();
  expect(sel('ws-new-work')).toBeNull();
  expect(sel('ws-empty-import')).toBeNull();
});

test('가져오기가 중간에 실패해도 옮긴 개수를 알리고 표를 다시 읽는다', async () => {
  const api = fakeWorkspaceApi();
  vi.spyOn(api, 'addWork').mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('올리기 실패'));
  const works = vi.spyOn(api, 'works');
  const local = [{ id: 'x1', title: '하나', kind: 'story' as const, status: 'draft' as const }, { id: 'x2', title: '둘', kind: 'story' as const, status: 'draft' as const }];
  render(<TeamHome api={api} workspace={TEAM} localWorks={local} now={NOW} onOpenWork={vi.fn()} onCreate={vi.fn()} onSettings={vi.fn()} />);
  await waitFor(() => expect(sel('ws-import-open')).not.toBeNull());
  await userEvent.click(sel('ws-import-open')!);
  for (const box of within(sel('ws-import-list')!).getAllByRole('checkbox')) await userEvent.click(box);
  await userEvent.click(sel('ws-import-go')!);
  await waitFor(() => expect(screen.getByText('작품 1개를 팀으로 가져왔어요')).toBeInTheDocument());
  expect(screen.getByText('올리기 실패')).toBeInTheDocument();
  await waitFor(() => expect(works).toHaveBeenCalledTimes(2));
});

test('초대 대기 행의 역할을 바꾸면 다시 보내기 전에 확인하고, 확인해야 보낸 뒤 안내한다', async () => {
  const api = fakeWorkspaceApi();
  const resend = vi.spyOn(api, 'resendInvite');
  render(<TeamSettings api={api} workspace={TEAM} now={NOW} onBack={vi.fn()} onChanged={vi.fn()} onLeft={vi.fn()} />);
  await waitFor(() => expect(document.querySelectorAll('[data-studio="ws-member-role"]')).toHaveLength(3));
  const invite = document.querySelector<HTMLElement>('[data-studio="ws-member"][data-row="invite:i1"]')!;
  await userEvent.selectOptions(within(invite).getByRole('combobox'), 'edit');
  expect(sel('ws-reinvite')).toHaveTextContent('minho@example.com');
  expect(resend).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: '취소' }));
  expect(resend).not.toHaveBeenCalled();
  await userEvent.selectOptions(within(invite).getByRole('combobox'), 'edit');
  await userEvent.click(sel('ws-reinvite-go')!);
  expect(resend).toHaveBeenCalledWith('ws1', 'i1', 'edit');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('minho@example.com 에게 편집 역할로 초대 메일을 다시 보냈어요'));
});

test('설정 결과 안내: 실패는 오류(alert)로 보인다', async () => {
  const api = fakeWorkspaceApi();
  vi.spyOn(api, 'setRole').mockRejectedValueOnce(new Error('권한이 없어요'));
  render(<TeamSettings api={api} workspace={TEAM} now={NOW} onBack={vi.fn()} onChanged={vi.fn()} onLeft={vi.fn()} />);
  await waitFor(() => expect(document.querySelectorAll('[data-studio="ws-member-role"]')).toHaveLength(3));
  const member = document.querySelector<HTMLElement>('[data-studio="ws-member"][data-row="member:u1"]')!;
  await userEvent.selectOptions(within(member).getByRole('combobox'), 'view');
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('권한이 없어요'));
});

test('마지막 관리자는 자기 역할을 바꿀 수 없고 안내가 보인다', async () => {
  render(<TeamSettings api={fakeWorkspaceApi()} workspace={TEAM} now={NOW} onBack={vi.fn()} onChanged={vi.fn()} onLeft={vi.fn()} />);
  await waitFor(() => expect(document.querySelectorAll('[data-studio="ws-member-role"]')).toHaveLength(3));
  const me = document.querySelector<HTMLElement>('[data-studio="ws-member"][data-row="member:me"]')!;
  expect(within(me).getByRole('combobox')).toBeDisabled();
  expect(within(me).getByText('마지막 관리자는 역할을 바꿀 수 없어요')).toBeInTheDocument();
  const other = document.querySelector<HTMLElement>('[data-studio="ws-member"][data-row="member:u1"]')!;
  expect(within(other).getByRole('combobox')).toBeEnabled();
});

test('일반 탭: 이름은 바뀌고 로고에서 실패해도 사이드바에 알린다', async () => {
  const api = fakeWorkspaceApi();
  vi.spyOn(api, 'setLogo').mockRejectedValueOnce(new Error('로고 주소가 틀렸어요'));
  const onChanged = vi.fn();
  render(<TeamSettings api={api} workspace={TEAM} now={NOW} onBack={vi.fn()} onChanged={onChanged} onLeft={vi.fn()} />);
  await waitFor(() => expect(sel('ws-settings-tab')).not.toBeNull());
  await userEvent.click(document.querySelector<HTMLElement>('[data-studio="ws-settings-tab"][data-value="general"]')!);
  const [name, logo] = within(sel('ws-general')!).getAllByRole('textbox');
  await userEvent.clear(name!); await userEvent.type(name!, '새 이름');
  await userEvent.type(logo!, 'https://example.com/logo.png');
  await userEvent.click(sel('ws-general-save')!);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('로고 주소가 틀렸어요'));
  expect(onChanged).toHaveBeenCalledOnce();
});

test('팀 작품을 받지 못하면 한 번 더 받아 보고, 그래도 안 되면 열지 않고 알린다', async () => {
  const api = fakeWorkspaceApi();
  const sync = vi.spyOn(api, 'sync').mockRejectedValue(new Error('오프라인'));
  const onOpenWork = vi.fn();
  const { value } = context(api, 'team');
  render(<StudioContext.Provider value={value}><TeamSection works={[]} onOpenWork={onOpenWork} onCreate={vi.fn()} storage={null} /></StudioContext.Provider>);
  await waitFor(() => expect(document.querySelectorAll('[data-studio="ws-work"]')).toHaveLength(3));
  await userEvent.click(within(document.querySelector<HTMLElement>('[data-row="a"]')!).getByRole('button', { name: '나비' }));
  await waitFor(() => expect(sel('ws-sync-error')).toHaveTextContent('오프라인'));
  expect(onOpenWork).not.toHaveBeenCalled();
  sync.mockResolvedValue({ added: [], updated: [], skipped: [] });
  await userEvent.click(within(document.querySelector<HTMLElement>('[data-row="a"]')!).getByRole('button', { name: '나비' }));
  await waitFor(() => expect(onOpenWork).toHaveBeenCalledWith('p-a'));
  expect(sel('ws-sync-error')).toBeNull();
});

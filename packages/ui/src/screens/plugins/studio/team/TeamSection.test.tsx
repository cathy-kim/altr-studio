import type { PluginApi } from '@opencharacter/core/studio';
import { act, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { StudioContext } from '../../../../studio-context.ts';
import { createStudioStore, pluginsRoute } from '../../../../studio-store.ts';
import { studioHost } from '../../../../studio-testing.ts';
import { HomeSidebar } from '../home/HomeSidebar.tsx';
import { TeamSection } from './TeamSection.tsx';
import { RemoveMemberDialog } from './RemoveMemberDialog.tsx';
import { MEMBERS, TEAM, fakeWorkspaceApi } from './team-testing.ts';

function context(workspace: ReturnType<typeof fakeWorkspaceApi>) {
  const store = createStudioStore({ name: 'plugins', view: 'studio', studioView: 'team' });
  return { store, value: { store, engine: studioHost({ packs: [] }), pluginApi: { workspace } as unknown as PluginApi } };
}
function memoryStorage() {
  const data = new Map<string, string>();
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}
const sel = (name: string) => document.querySelector<HTMLElement>('[data-studio="' + name + '"]');

test('플래그가 꺼져 있으면(features 에 workspace 없음) 사이드바에 작업공간 전환이 없다', async () => {
  const off = fakeWorkspaceApi({ on: false });
  const enabled = vi.spyOn(off, 'enabled');
  const { value } = context(off);
  await act(async () => { render(<StudioContext.Provider value={value}><HomeSidebar works={[]} onOpenWork={vi.fn()} onReplay={vi.fn()} /></StudioContext.Provider>); });
  expect(enabled).toHaveBeenCalled();
  expect(sel('ws-switch')).toBeNull();
});

test('켜져 있으면 지금 팀을 보이고, 고르면 지금 작업공간을 바꿔 팀 홈(또는 개인 홈)으로 간다', async () => {
  const api = fakeWorkspaceApi();
  const setCurrent = vi.spyOn(api, 'setCurrent');
  const { value, store } = context(api);
  store.getState().navigate({ name: 'plugins', view: 'studio', studioView: 'home' });
  render(<StudioContext.Provider value={value}><HomeSidebar works={[]} onOpenWork={vi.fn()} onReplay={vi.fn()} /></StudioContext.Provider>);
  await waitFor(() => expect(sel('ws-switch-open')).toHaveTextContent('BRND 작가팀'));
  await userEvent.click(sel('ws-switch-open')!);
  await userEvent.click(document.querySelector<HTMLElement>('[data-studio="ws-pick"][data-workspace=""]')!);
  expect(setCurrent).toHaveBeenCalledWith(null);
  await waitFor(() => expect(pluginsRoute(store.getState().route)?.studioView).toBe('home'));
  await waitFor(() => expect(sel('ws-switch-open')).toHaveTextContent('내 작업공간'));
  await userEvent.click(sel('ws-switch-open')!);
  await userEvent.click(document.querySelector<HTMLElement>('[data-studio="ws-pick"][data-workspace="ws1"]')!);
  expect(setCurrent).toHaveBeenLastCalledWith('ws1');
  await waitFor(() => expect(pluginsRoute(store.getState().route)?.studioView).toBe('team'));
});

test('초대받아 들어온 사람의 첫 방문에만 코치마크 2장, 닫으면 다시 뜨지 않는다', async () => {
  const member = { ...TEAM, role: 'edit' as const };
  const api = fakeWorkspaceApi({ team: member });
  const { value } = context(api);
  const storage = memoryStorage();
  const first = render(<StudioContext.Provider value={value}><TeamSection works={[]} onOpenWork={vi.fn()} onCreate={vi.fn()} storage={storage} /></StudioContext.Provider>);
  await waitFor(() => expect(sel('coach')).not.toBeNull());
  expect(sel('coach')).toHaveAttribute('data-target', 'ws-head');
  expect(screen.getByText('1 / 2')).toBeInTheDocument();
  await userEvent.click(sel('coach-next')!);
  expect(sel('coach')).toHaveAttribute('data-target', 'ws-table');
  await userEvent.click(sel('coach-next')!);
  expect(sel('coach')).toBeNull();
  expect(storage.data.get('altr-ws-onboarded:ws1')).toBe('1');
  first.unmount();
  render(<StudioContext.Provider value={value}><TeamSection works={[]} onOpenWork={vi.fn()} onCreate={vi.fn()} storage={storage} /></StudioContext.Provider>);
  await waitFor(() => expect(sel('ws-home')).not.toBeNull());
  await waitFor(() => expect(document.querySelectorAll('[data-studio="ws-work"]')).toHaveLength(3));
  expect(sel('coach')).toBeNull();
});

test('만든 관리자에게는 코치마크를 띄우지 않는다', async () => {
  const { value } = context(fakeWorkspaceApi());
  render(<StudioContext.Provider value={value}><TeamSection works={[]} onOpenWork={vi.fn()} onCreate={vi.fn()} storage={memoryStorage()} /></StudioContext.Provider>);
  await waitFor(() => expect(document.querySelectorAll('[data-studio="ws-work"]')).toHaveLength(3));
  expect(sel('coach')).toBeNull();
});

test('마지막 관리자는 내보내기 버튼 대신 안내, 아니면 결과 세 줄과 위험 버튼', async () => {
  const onConfirm = vi.fn(async () => undefined);
  const last = render(<RemoveMemberDialog member={MEMBERS[0]!} teamName="BRND 작가팀" lastAdmin onConfirm={onConfirm} onClose={vi.fn()} />);
  expect(sel('ws-last-admin')).not.toBeNull();
  expect(sel('ws-remove-go')).toBeNull();
  last.unmount();
  render(<RemoveMemberDialog member={MEMBERS[1]!} teamName="BRND 작가팀" lastAdmin={false} onConfirm={onConfirm} onClose={vi.fn()} />);
  expect(document.querySelectorAll('[data-studio="ws-remove-result"] li')).toHaveLength(3);
  expect(sel('ws-remove-go')).toHaveAttribute('data-variant', 'danger');
  await userEvent.click(sel('ws-remove-go')!);
  expect(onConfirm).toHaveBeenCalledOnce();
});

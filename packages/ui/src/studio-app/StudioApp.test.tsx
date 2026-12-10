import type { PluginApi } from '@opencharacter/core/studio';
import { setLocale } from '@opencharacter/core/locale';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { StudioRoute } from '../studio-store.ts';
import { studioHost } from '../studio-testing.ts';
import { STUDIO_START, StudioApp, studioOnlyRoute } from './StudioApp.tsx';

const api: PluginApi = {
  market: async () => [], wallet: async () => ({ balance: 0, monthlySpend: 0, purchases: [], topups: [], usage: [] }),
  author: { register: vi.fn(), ledger: async () => [] }, authorPayouts: async () => [],
  list: async () => [], detail: vi.fn(), inspect: vi.fn(), install: vi.fn(), setEnabled: vi.fn(), revoke: vi.fn(),
  remove: vi.fn(), plan: vi.fn(), run: vi.fn(), cancel: vi.fn(), answerApproval: vi.fn(),
  refs: { import: vi.fn(), list: async () => [] }, onEvent: () => () => {},
};

afterEach(() => { setLocale('ko'); });

describe('Studio 단독 앱', () => {
  test('서재·Story·World 없이 Studio 홈을 열고, 전환기 대신 Studio 이름만 둔다', async () => {
    const { container } = await act(async () => render(<StudioApp engine={studioHost({ packs: [] })} pluginApi={api} />));
    expect(container.querySelector('[data-app="studio-only"]')).not.toBeNull();
    expect(container.querySelector('[data-studio="studio"]')).not.toBeNull();
    // 본 앱 틀(서재 사이드바·전환기 메뉴)과 World 막대는 없다.
    expect(container.querySelector('[data-app-aside]')).toBeNull();
    expect(container.querySelector('[data-app-switcher]')).toBeNull();
    expect(container.querySelector('[data-from]')).toBeNull();
    expect(container.querySelector('[data-app-solo]')).not.toBeNull();
  });

  test('호스트는 Studio 몫(연결 상태·팩 읽기·이벤트)만 있으면 된다: 엔진의 대화·기억 메서드를 부르지 않고, 로그인 이벤트에 연결 상태를 다시 읽는다', async () => {
    const host = studioHost({ packs: [] });
    const connections = vi.spyOn(host, 'connections');
    const listPacks = vi.spyOn(host, 'listPacks');
    // 엔진 메서드를 부르면 바로 드러나게, Studio 몫 밖 이름은 모두 던지는 프록시로 감싼다.
    const strict = new Proxy(host, { get: (target, key) => {
      if (key in target) return Reflect.get(target, key);
      throw new Error(`Studio 가 호스트 밖 메서드를 불렀다: ${String(key)}`);
    } });
    // 계정 칸은 화면의 첫 연결 확인 뒤 한 박자 늦게 읽는다: 그 박자까지 넘긴다.
    const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    await act(async () => render(<StudioApp engine={strict} pluginApi={api} />));
    await settle();
    expect(listPacks).toHaveBeenCalled();
    const before = connections.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    await act(async () => { host.emit({ type: 'login' }); });
    await settle();
    expect(connections.mock.calls.length).toBeGreaterThan(before);
    // 모르는 이벤트는 넘긴다.
    const after = connections.mock.calls.length;
    await act(async () => { host.emit({ type: 'text' }); });
    await settle();
    expect(connections.mock.calls.length).toBe(after);
  });

  test('Studio 안 경로만 받는다: 플러그인 영역은 Studio 안 같은 화면으로, 다른 앱 경로는 지금 화면에 머문다', () => {
    const work: StudioRoute = { name: 'plugins', view: 'studio', packId: 'w1' };
    expect(studioOnlyRoute(work, STUDIO_START)).toBe(work);
    expect(studioOnlyRoute({ name: 'plugins', view: 'manage' }, STUDIO_START)).toEqual({ name: 'plugins', view: 'studio', studioView: 'skills', studioTab: 'installed' });
    expect(studioOnlyRoute({ name: 'plugins', view: 'sales' }, STUDIO_START)).toMatchObject({ view: 'studio', studioView: 'sales' });
    const away: StudioRoute[] = [{ name: 'library' }, { name: 'settings' }, { name: 'connect' }, { name: 'detail', packId: 'w1' }, { name: 'plugins', view: 'wallet' }];
    for (const route of away) expect(studioOnlyRoute(route, work)).toBe(work);
  });
});

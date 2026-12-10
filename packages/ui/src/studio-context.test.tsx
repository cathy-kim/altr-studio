import type { PluginApi } from '@opencharacter/core/studio';
import { setLocale } from '@opencharacter/core/locale';
import { act, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { StudioContext, useHostEvents, usePluginApi, useStudio, useStudioState, type StudioContextValue } from './studio-context.ts';
import { createStudioStore } from './studio-store.ts';
import { studioHost } from './studio-testing.ts';

afterEach(() => { setLocale('ko'); });

function wrap(value: StudioContextValue) {
  return ({ children }: { children: ReactNode }) => <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

describe('Studio 컨텍스트', () => {
  test('앱 틀 밖에서 Studio 훅을 쓰면 알 수 있는 오류를 던진다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useStudio())).toThrow('Studio 화면 밖에서는 쓸 수 없습니다. 앱이 StudioContext 를 넣어야 합니다.');
    vi.restoreAllMocks();
  });

  test('플러그인 API 가 없는 앱에서 usePluginApi 는 던진다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const value = { engine: studioHost(), store: createStudioStore({ name: 'plugins', view: 'studio' }) };
    expect(() => renderHook(() => usePluginApi(), { wrapper: wrap(value) })).toThrow('플러그인 API가 연결되지 않았습니다.');
    vi.restoreAllMocks();
    const pluginApi = { onEvent: () => () => undefined } as unknown as PluginApi;
    expect(renderHook(() => usePluginApi(), { wrapper: wrap({ ...value, pluginApi }) }).result.current).toBe(pluginApi);
  });

  test('useStudioState 는 저장소를 구독해 경로가 바뀌면 다시 그린다', () => {
    const store = createStudioStore({ name: 'plugins', view: 'studio' });
    const { result } = renderHook(() => useStudioState(s => s.route.name), { wrapper: wrap({ engine: studioHost(), store }) });
    expect(result.current).toBe('plugins');
    act(() => { store.getState().navigate({ name: 'settings' }); });
    expect(result.current).toBe('settings');
  });

  test('useHostEvents 는 한 번만 구독하고 마지막 듣는 함수로 넘기며, 화면을 내리면 구독을 푼다', () => {
    const host = studioHost();
    const subscribe = vi.spyOn(host, 'onEvent');
    const seen: string[] = [];
    function Listener({ tag }: { tag: string }) {
      useHostEvents(event => { seen.push(`${tag}:${event.type}`); });
      return null;
    }
    const value = { engine: host, store: createStudioStore({ name: 'plugins', view: 'studio' }) };
    const view = render(<StudioContext.Provider value={value}><Listener tag="a" /></StudioContext.Provider>);
    view.rerender(<StudioContext.Provider value={value}><Listener tag="b" /></StudioContext.Provider>);
    act(() => { host.emit({ type: 'login' }); });
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['b:login']);
    view.unmount();
    host.emit({ type: 'login' });
    expect(seen).toEqual(['b:login']);
  });
});

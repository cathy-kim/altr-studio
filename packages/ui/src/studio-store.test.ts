import { afterEach, describe, expect, test, vi } from 'vitest';
import { createStudioStore, pluginsRoute, savedTheme, saveTheme, type StudioRoute } from './studio-store.ts';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Studio 경로·저장소', () => {
  test('pluginsRoute 는 Studio·플러그인 영역 경로만 돌려주고, 본 앱의 다른 경로(이름만 아는 것)는 undefined', () => {
    expect(pluginsRoute({ name: 'plugins', view: 'studio', packId: 'w' })).toEqual({ name: 'plugins', view: 'studio', packId: 'w' });
    expect(pluginsRoute({ name: 'connect' })).toBeUndefined();
    expect(pluginsRoute({ name: 'chat' })).toBeUndefined();
  });

  test('기본 저장소는 부탁받은 경로로 옮기고, 받는 규칙이 지금 경로를 돌려주면 머문다(상태를 바꾸지 않는다)', () => {
    const open = createStudioStore({ name: 'plugins', view: 'studio' });
    open.getState().navigate({ name: 'library' });
    expect(open.getState().route).toEqual({ name: 'library' });

    const stay = createStudioStore({ name: 'plugins', view: 'studio' }, (next, current) => (next.name === 'plugins' ? next : current));
    const listener = vi.fn();
    stay.subscribe(listener);
    stay.getState().navigate({ name: 'settings' });
    expect(stay.getState().route).toEqual({ name: 'plugins', view: 'studio' });
    expect(listener).not.toHaveBeenCalled();
    const work: StudioRoute = { name: 'plugins', view: 'studio', packId: 'w' };
    stay.getState().navigate(work);
    expect(stay.getState().route).toBe(work);
  });

  test('bump 은 revision 을 하나 올린다', () => {
    const store = createStudioStore({ name: 'plugins', view: 'studio' });
    store.getState().bump();
    store.getState().bump();
    expect(store.getState().revision).toBe(2);
  });

  test('테마는 본 앱과 같은 키에 두고, 저장소가 없거나 모르는 값이면 system', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
    expect(savedTheme()).toBe('system');
    saveTheme('dark');
    expect(values.get('opencharacter.theme')).toBe('dark');
    expect(createStudioStore({ name: 'plugins', view: 'studio' }).getState().theme).toBe('dark');
    values.set('opencharacter.theme', 'neon');
    expect(savedTheme()).toBe('system');
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('막힘'); }, setItem: () => { throw new Error('막힘'); } });
    expect(savedTheme()).toBe('system');
    expect(() => saveTheme('light')).not.toThrow();
  });
});

import { expect, test, vi } from 'vitest';
import type { PluginIpcEvent } from '@opencharacter/core/studio';
import { createPluginClient } from '../plugin-wire.ts';

function wire() {
  const listeners = new Set<(event: PluginIpcEvent) => void>();
  const emit = (event: PluginIpcEvent) => { for (const listener of listeners) listener(event); };
  const client = createPluginClient(async () => undefined, listener => { listeners.add(listener); return () => { listeners.delete(listener); }; });
  return { api: client.pluginApi, emit };
}
const lock = { type: 'market-locked', requested: 'US', applied: 'KR', until: '2026-11-28T00:00:00.000Z' } as const;

test('화면이 구독하기 전에 온 시장 잠금 안내를 첫 구독자에게 한 번만 넘긴다', () => {
  const { api, emit } = wire();
  emit(lock);
  const first = vi.fn();
  const off = api.onMarketLocked!(first);
  expect(first).toHaveBeenCalledExactlyOnceWith({ requested: 'US', applied: 'KR', until: lock.until });
  off();
  const second = vi.fn();
  api.onMarketLocked!(second);
  expect(second).not.toHaveBeenCalled();
});

test('구독 중에 온 안내는 바로 넘기고 보관하지 않는다', () => {
  const { api, emit } = wire();
  const live = vi.fn();
  const off = api.onMarketLocked!(live);
  emit(lock);
  emit({ type: 'signed-out' } as PluginIpcEvent);
  expect(live).toHaveBeenCalledTimes(1);
  off();
  const later = vi.fn();
  api.onMarketLocked!(later);
  expect(later).not.toHaveBeenCalled();
});

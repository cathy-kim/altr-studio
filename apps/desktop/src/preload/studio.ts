import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { PLUGINS, PLUGIN_EVENTS } from '../plugin-channel.ts';
import type { PluginWire } from '../plugin-wire.ts';
import type { LocaleSettingsApi, PluginIpcEvent } from '@opencharacter/core/studio';

// Studio 단독 빌드(--mode studio)의 프리로드. 본 앱 프리로드(index.ts)와 같은 중계 중 Studio 가 쓰는 것만 연다:
// 플러그인 중계, 엔진 호출·이벤트, 언어 설정, 팩 목록 바뀜, 가져오기 고르기. 휴대폰·웹 연결(릴레이)·모바일 데이터·커뮤니티·World 는 없다.
// 값으로 가져오는 공유 모듈은 채널 이름(plugin-channel.ts)뿐이다: core·zod·yaml·언어 문구를 sandbox 프리로드에 묶지 않는다.
contextBridge.exposeInMainWorld('pluginWire', {
  invoke: cmd => ipcRenderer.invoke(PLUGINS, cmd),
  subscribe: fn => {
    const handler = (_event: IpcRendererEvent, message: PluginIpcEvent) => fn(message);
    ipcRenderer.on(PLUGIN_EVENTS, handler);
    return () => { ipcRenderer.removeListener(PLUGIN_EVENTS, handler); };
  },
} satisfies PluginWire);

contextBridge.exposeInMainWorld('engine', {
  localeSettings: {
    read: () => ipcRenderer.invoke('app:locale:read'),
    save: (locale, gender) => ipcRenderer.invoke('app:locale:save', locale, gender),
  } satisfies LocaleSettingsApi,
  invoke: (method: string, args: unknown[]): Promise<unknown> => ipcRenderer.invoke(`engine:${method}`, ...args),
  onEvent: (fn: (event: unknown) => void): (() => void) => {
    const handler = (_e: IpcRendererEvent, event: unknown): void => fn(event);
    ipcRenderer.on('engine:event', handler);
    return () => { ipcRenderer.removeListener('engine:event', handler); };
  },
  // 팩 목록이 바뀜(가져오기·삭제·설치·Studio 편집). 채널 이름은 메인의 pack-changes.ts 와 같다.
  onPacksChanged: (fn: () => void): (() => void) => {
    const handler = (): void => fn();
    ipcRenderer.on('app:packs:changed', handler);
    return () => { ipcRenderer.removeListener('app:packs:changed', handler); };
  },
  pickImport: (): Promise<unknown> => ipcRenderer.invoke('app:pickImport'),
});

import { describe, expect, test, vi } from 'vitest';
import { ConnectorError, type LoginEvent, type PackSummary, type StudioHost } from '@opencharacter/core/studio';
import { createIpcStudioHost, STUDIO_HOST_METHODS } from '../studio-wire.ts';
import { registerStudioHostIpc } from './studio-ipc.ts';

// Studio 단독 빌드의 호스트 IPC: 메인(registerStudioHostIpc)과 렌더러(createIpcStudioHost)가 같은 채널·응답 모양으로 잇는다.
const pack: PackSummary = { id: 'seoha', name: '서하', kind: 'story', market: 'KR', language: 'ko', rating: 'all', tags: [], local: true,
  coverPath: '/home/packs/seoha/cover.png', characters: [{ id: 'seoha', name: '서하', portraitPath: '/outside/x.png' }] };

function fakeHost(): StudioHost & { emit(event: LoginEvent): void } {
  const listeners = new Set<(e: LoginEvent) => void>();
  return {
    connections: async () => [{ id: 'chatgpt', connected: true }],
    listPacks: async () => [pack],
    getPack: async () => undefined,
    setApiConnection: async () => undefined,
    disconnect: async () => undefined,
    login: async () => { throw new ConnectorError('auth', '다시 로그인해 주세요'); },
    cancelLogin: async () => undefined,
    importPack: async () => ({ ok: true, pack }),
    removePack: async () => { throw new Error('없는 작품'); },
    onEvent(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    emit(event) { for (const listener of listeners) listener(event); },
  };
}

function wire(host: StudioHost, trusted: (event: unknown) => boolean = () => true) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const sent: LoginEvent[] = [];
  const off = registerStudioHostIpc({ handle: (channel, fn) => { handlers.set(channel, fn); } }, host, event => sent.push(event), {
    toAssetUrl: path => path.startsWith('/home/packs/') ? 'oc-asset://pack/' + path.slice('/home/packs/'.length) : undefined, trusted,
  });
  let listener: ((e: LoginEvent) => void) | undefined;
  const renderer = createIpcStudioHost({
    invoke: async (method, args) => handlers.get('engine:' + method)!({ frame: 'main' }, ...args),
    onEvent: fn => { listener = fn; return () => { listener = undefined; }; },
  });
  return { handlers, sent, off, renderer, deliver: (e: LoginEvent) => listener?.(e) };
}

describe('Studio 호스트 IPC', () => {
  test('Studio 호스트 메서드만 engine:<method> 로 열고, 팩 경로는 oc-asset 주소로만 보낸다', async () => {
    const { handlers, renderer } = wire(fakeHost());
    expect([...handlers.keys()]).toEqual(STUDIO_HOST_METHODS.map(method => 'engine:' + method));
    expect(handlers.has('engine:send')).toBe(false);
    expect(await renderer.listPacks()).toEqual([{ ...pack, coverPath: 'oc-asset://pack/seoha/cover.png', characters: [{ id: 'seoha', name: '서하' }] }]);
    expect(await renderer.importPack({ kind: 'folder', path: '/x' })).toMatchObject({ ok: true, pack: { coverPath: 'oc-asset://pack/seoha/cover.png' } });
  });

  test('연결 오류는 종류를 지닌 채 렌더러에서 다시 던지고, 다른 오류는 글만 넘긴다', async () => {
    const { renderer } = wire(fakeHost());
    const login = await renderer.login('chatgpt').catch((error: unknown) => error);
    expect(login).toBeInstanceOf(ConnectorError);
    expect(login).toMatchObject({ kind: 'auth', message: '다시 로그인해 주세요' });
    await expect(renderer.removePack('x')).rejects.toThrow('없는 작품');
  });

  test('신뢰하지 않는 보낸 쪽은 호스트를 부르지 않고 거절한다', async () => {
    const host = fakeHost();
    const connections = vi.spyOn(host, 'connections');
    const { handlers } = wire(host, () => false);
    expect(await handlers.get('engine:connections')!({ frame: 'other' })).toMatchObject({ ok: false });
    expect(connections).not.toHaveBeenCalled();
  });

  test('로그인 이벤트를 창으로 보내고, 해제하면 멈춘다', () => {
    const host = fakeHost();
    const { sent, off } = wire(host);
    host.emit({ type: 'login', id: 'chatgpt', state: 'done' });
    off();
    host.emit({ type: 'login', id: 'grok', state: 'done' });
    expect(sent).toEqual([{ type: 'login', id: 'chatgpt', state: 'done' }]);
  });
});

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { LoginEvent } from '@opencharacter/core/studio';
import { createStudioHost } from './studio-host.ts';

// Studio 호스트(공개)만으로 연결·로그인·팩 보관함이 돈다. 대화 엔진·대화 저장소 없이 만든다.
const SECRET = 'sk-secret-123456';
let home: string;
let source: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'occ-studio-host-'));
  // 가져올 작은 팩 폴더(캐릭터 하나).
  source = join(home, 'src', 'seoha');
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'pack.json'), JSON.stringify({ id: 'seoha', version: '1.0.0', name: '서하', kind: 'character', creator: '작가', rating: 'all', price: 0, license: 'personal' }));
  await writeFile(join(source, 'character.yaml'), JSON.stringify({ id: 'seoha', name: '서하', persona: '책방 주인', speech: '차분하게', greeting: '어서 오세요.' }));
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

function events(host: { onEvent(listener: (e: LoginEvent) => void): () => void }): LoginEvent[] {
  const seen: LoginEvent[] = [];
  host.onEvent((event) => seen.push(event));
  return seen;
}

describe('createStudioHost', () => {
  test('구독 로그인은 주소·끝 이벤트를 보내고, 연결 상태가 켜진다. 실패는 비밀값 없는 failed 이벤트다', async () => {
    const opened: string[] = [];
    const host = createStudioHost({ home, openUrl: (url) => opened.push(url), loginWith: {
      chatgpt: async (o) => {
        o.openUrl('https://auth.openai.com/oauth/authorize?x=1');
        await o.store.save('chatgpt', { accessToken: SECRET });
      },
      grok: async () => { throw new Error(`exchange failed refresh_token=${SECRET}`); },
    } });
    const seen = events(host);
    await host.login('chatgpt');
    expect(seen).toEqual([
      { type: 'login', id: 'chatgpt', state: 'open-url', url: 'https://auth.openai.com/oauth/authorize?x=1' },
      { type: 'login', id: 'chatgpt', state: 'done' },
    ]);
    expect(opened).toEqual(['https://auth.openai.com/oauth/authorize?x=1']);
    expect((await host.connections()).find((c) => c.id === 'chatgpt')?.connected).toBe(true);

    await expect(host.login('grok')).resolves.toBeUndefined();
    expect(seen.at(-1)).toMatchObject({ type: 'login', id: 'grok', state: 'failed' });
    expect(JSON.stringify(seen)).not.toContain(SECRET);
    await host.disconnect('chatgpt');
    expect((await host.connections()).find((c) => c.id === 'chatgpt')?.connected).toBe(false);
  });

  test('직접 API 를 설정하면 연결 상태에 주소·모델이 보인다', async () => {
    const host = createStudioHost({ home });
    await host.setApiConnection({ baseUrl: 'https://api.example.test/v1', apiKey: SECRET, model: 'model-a' });
    const direct = (await host.connections()).find((c) => c.id === 'openai-compatible');
    expect(direct).toMatchObject({ connected: true });
    expect(direct?.detail).toContain('model-a');
    expect(JSON.stringify(await host.connections())).not.toContain(SECRET);
  });

  test('stopLogins 는 진행 중인 로그인을 끊는다', async () => {
    let signal: AbortSignal | undefined;
    const host = createStudioHost({ home, loginWith: { chatgpt: (o) => new Promise<void>((_resolve, reject) => {
      signal = o.signal;
      o.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }) } });
    const pending = host.login('chatgpt');
    await expect.poll(() => signal).toBeDefined();
    host.stopLogins();
    await pending;
    expect(signal?.aborted).toBe(true);
  });

  test('팩 폴더를 가져오고 목록·내용·삭제가 되며, 목록이 바뀔 때마다 알린다', async () => {
    const host = createStudioHost({ home });
    let changes = 0;
    host.onPacksChanged(() => { changes += 1; });
    const imported = await host.importPack({ kind: 'folder', path: source });
    expect(imported.ok && imported.pack).toMatchObject({ id: 'seoha', local: true });
    expect((await host.listPacks()).map((pack) => pack.id)).toEqual(['seoha']);
    expect((await host.getPack('seoha'))?.manifest.id).toBe('seoha');
    host.packsChanged('seoha');
    await host.removePack('seoha');
    expect(await host.listPacks()).toEqual([]);
    expect(changes).toBe(3);
  });

  test('본 앱 확장이 없으면 캐릭터 카드는 가져오지 않는다(팩 폴더·.ocpack 만)', async () => {
    const file = join(home, 'mira.json');
    await writeFile(file, JSON.stringify({ spec: 'chara_card_v2', data: { name: 'Mira', description: '', personality: '', first_mes: 'Hello.', mes_example: '', tags: [] } }));
    const host = createStudioHost({ home });
    const result = await host.importPack({ kind: 'card', path: file, rating: 'all' });
    expect(result.ok).toBe(false);
    expect(await host.listPacks()).toEqual([]);
  });
});

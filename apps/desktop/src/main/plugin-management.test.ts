import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { join } from 'node:path';
import type { InstalledPlugin } from '@opencharacter/core/studio';
import { PluginStore } from '@opencharacter/node/studio';
import { expect, test, vi } from 'vitest';
import { createManagement } from './plugin-management.ts';

const plugin: InstalledPlugin = { id: 'example', version: '1.0.0', installedAt: 12, dir: '/unused', trust: 'builtin',
  kind: 'skill', enabled: true, granted: { net: [], fs: { read: [], write: [] }, accounts: [], adult: false, cost: 'subscription' } };
test('실행할 때만 프로세스가 보이고 게시된 macOS 대상에서 실제 수신 포트와 종료 로그를 읽는다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-process-'));
  const manager = createManagement(new PluginStore(home), async () => null);
  const server = createServer().listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('테스트 포트 없음');
    const tracked = manager.running('local-mcp', 'local-process', process.pid);
    const active = await manager.api.desktop();
    expect(active.processes[0]).toMatchObject({ pluginId: 'local-mcp', pid: process.pid });
    if (process.platform === 'darwin') expect(active.processes[0]?.ports).toContain(address.port);
    tracked.close();
    expect((await manager.api.desktop()).processes).toEqual([]);
    expect((await manager.api.desktop()).logs.map(log => log.text)).toEqual(['실행 종료', '실행 시작']);
  } finally { server.close(); manager.close(); await rm(home, { recursive: true, force: true }); }
});
test('첫 실행 허용은 실행 또는 설치에 묶이고 취소·거절은 실행할 수 없다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-first-use-'));
  const manager = createManagement(new PluginStore(home), async () => null);
  const signal = new AbortController().signal;
  const run = { model: 'Claude', quantity: '글 1회', capKrw: 0 };
  try {
    const first = manager.beforeRun(plugin, signal, run);
    await vi.waitFor(() => expect(manager.api.pendingConsent()).resolves.toMatchObject({ pluginId: plugin.id, run }));
    const answer = async (choice: 'deny' | 'once' | 'always') => {
      const request = await manager.api.pendingConsent();
      await manager.api.answerConsent(request!.id, choice);
    };
    await answer('once'); await first;
    const next = manager.beforeRun(plugin, signal, run);
    await answer('always'); await next;
    await manager.beforeRun(plugin, signal, run);
    expect(await manager.api.pendingConsent()).toBeNull();
    const changed = manager.beforeRun(plugin, signal, { ...run, capKrw: 200 });
    const refused = expect(changed).rejects.toThrow();
    await answer('deny'); await refused;
    const newer = manager.beforeRun({ ...plugin, installedAt: 13 }, signal, run);
    const rejected = expect(newer).rejects.toThrow();
    await answer('deny'); await rejected;
  } finally { manager.close(); await rm(home, { recursive: true, force: true }); }
});

test('선택한 스킬 폴더의 실제 변경을 읽고 두 기기를 공개 카드로 페어링한다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-desktop-a-'));
  const other = await mkdtemp(join(tmpdir(), 'oc-desktop-b-'));
  const a = createManagement(new PluginStore(home), async () => home);
  const b = createManagement(new PluginStore(other), async () => null, {
    scope:'fixture', read:async (_device,month) => month === '2026-11' ? 1 : 0,
  });
  try {
    await writeFile(join(home, 'SKILL.md'), '---\nname: demo\ndescription: first\n---\nHello');
    await a.api.watchFolder();
    expect((await a.api.desktop()).folders[0]?.skills).toEqual(['demo']);
    await writeFile(join(home, 'SKILL.md'), '---\nname: changed\ndescription: updated\n---\nHi');
    await vi.waitFor(async () => expect((await a.api.desktop()).folders[0]?.skills).toEqual(['changed']), { timeout: 5000 });
    const runs = join(other, 'plugins', 'runs');
    await mkdir(runs);
    await writeFile(join(runs, 'new.json'), JSON.stringify({ runId: 'new', steps: [], at: new Date(2026, 10, 3).getTime(), budgetAfter: { milliwon: 4200 } }));
    for (const [runId, pluginId, steps] of [
      ['text', 'humanize', []], ['image', 'scene-image', [{ tool: 'scene_image', status: 'ok' }, { tool: 'scene_image', status: 'skipped' }]],
      ['external', 'bgm', [{ tool: 'bgm', costMilliwon: 7000, status: 'ok' }]],
      ['credit', 'voice', [{ tool: 'hosted_tts', costMilliwon: 120000, status: 'ok' }]],
    ]) await writeFile(join(runs, runId + '.json'), JSON.stringify({ runId, pluginId, steps, stop: 'completed', at: new Date(2026, 10, 4).getTime() }));
    const clock = vi.spyOn(Date, 'now');
    const recipient = await a.api.pairingAddress();
    const sender = await b.api.pairingAddress();
    let older: string, card: string;
    try {
      clock.mockReturnValue(1000);
      older = await b.api.deviceCard('2026-11', recipient);
      clock.mockReturnValue(2000);
      card = await b.api.deviceCard('2026-11', recipient);
    } finally { clock.mockRestore(); }
    const forged = JSON.parse(card); forged.tag = Buffer.alloc(16).toString('base64');
    await expect(a.api.pair(JSON.stringify(forged), sender)).rejects.toThrow('연결 카드');
    await expect(a.api.pair(card, recipient)).rejects.toThrow('주소');
    await a.api.pair(card, sender);
    await a.api.pair(card, sender);
    await a.api.pair(older, sender);
    const peers = await a.api.devices('2026-11');
    expect(peers).toHaveLength(2);
    expect(peers[1]).toMatchObject({ month: '2026-11', at: 2000, runs: 5, milliwon: 4200,
      usage: { texts: 1, images: 1, credits: 121, songs: 1 } });
    expect(peers[0]?.usage?.credits).toBe(0);
    expect((await b.api.devices('2026-10'))[0]?.runs).toBe(0);
    await expect(b.api.pair(card, sender)).rejects.toThrow();
    await expect(a.api.deviceCard('2026-11', recipient)).rejects.toThrow();
  } finally {
    a.close(); b.close();
    await Promise.all([home, other].map(path => rm(path, { recursive: true, force: true })));
  }
});

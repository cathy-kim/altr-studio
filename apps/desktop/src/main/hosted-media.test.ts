import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PackManifestSchema, type InstalledPlugin } from '@opencharacter/core/studio';
import { createPluginHost } from './plugin-host.ts';
import { test, vi, expect } from 'vitest';
import { hostedMediaRuns } from './hosted-media.ts';
import { PluginStore } from '@opencharacter/node/studio';
import { createManagement } from './plugin-management.ts';

test('금액이 같은 모델 변경과 TTS·효과음 전환에 각각 새 승인이 필요하다', async () => {
  const home = await mkdtemp(join(tmpdir(),'oc-media-consent-'));
  const manager = createManagement(new PluginStore(home),async()=>null);
  const plugin: InstalledPlugin = {id:'voice',dir:home,enabled:true,version:'1',trust:'builtin',
    kind:'remote-mcp',installedAt:1,granted:{accounts:[],cost:'credit',fs:{read:[],write:[]},net:[],adult:false}};
  let model = 'voice-v1';
  const generate = vi.fn(async()=>({audio:'audio'}));
  const runs = hostedMediaRuns(home,{quote:async ({kind})=>({model,kind,provider:'fixture',apiCost:1,
    serviceFee:0,rounding:0,total:1}),generate},async()=>plugin,()=>plugin,manager.beforeRun);
  try {
    for (const [kind,version] of [['tts','voice-v1'],['tts','voice-v2'],['sfx','voice-v2']] as const) {
      model = version;
      const order = await runs.mediaQuote({kind,text:'책방'});
      const before = generate.mock.calls.length;
      const pending = runs.mediaGenerate(order);
      await vi.waitFor(async()=>expect(await manager.api.pendingConsent()).toMatchObject({run:{model,operation:kind,capKrw:0,capCredits:1}}));
      expect(generate).toHaveBeenCalledTimes(before);
      await manager.api.answerConsent((await manager.api.pendingConsent())!.id,'always');
      await pending;
      expect(generate).toHaveBeenCalledTimes(before+1);
    }
  } finally { manager.close(); await rm(home,{recursive:true,force:true}); }
});

test('음악 호스트가 견적과 실행 직전에 실제 프로젝트 등급·저장된 도구 권한을 다시 확인한다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'studio-media-policy-'));
  const manifest = PackManifestSchema.parse({id:'project',version:'1.0.0',name:'작품',kind:'story',creator:'작가',rating:'19',price:0,license:'personal'});
  const conversation = { id:'talk', packId:'project-local', characterId:'author', title:'작품', provider:'claude' as 'claude' | 'grok',
    model:'test', headId:'head', createdAt:1, updatedAt:1 };
  const resolveChatListing = vi.fn(async (id: string) => id === 'project-local'
    ? { pluginId:'paid', rating:'19' as const, owned:true } : null);
  const opts: Parameters<typeof createPluginHost>[0] = { home, isolated:true, workerUrl:new URL(import.meta.url),
    builtinDir:join(import.meta.dirname,'../../../../plugins/builtin'), pick:async () => null,
    resolveChatListing,
    engine:{getPack: async id => ['project','project-local'].includes(id) ? {manifest:{...manifest,id},characters:[],lore:[]} : undefined,
      connections:async()=>[{id:'grok',connected:true}]},
    extensions:{conversations:async()=>[conversation]},
    connections:async()=>[], connector:() => {throw Error('unexpected');} };
  vi.stubEnv('OPENCHARACTER_E2E_MARKET_URL','http://127.0.0.1:3099');
  vi.stubEnv('OPENCHARACTER_E2E_MARKET_BEARER','fixture');
  const fetcher = vi.spyOn(globalThis,'fetch').mockImplementation(async (url,init) => {
    if (String(url).endsWith('/v1/account')) return Response.json({ id:'dev', key:'market:' + 'a'.repeat(64), aliases:[] });
    if (String(url).endsWith('/v1/images')) return Response.json({ image:'data:image/png;base64,c25hcA==', balance:2 });
    if (String(url).endsWith('/installed')) return Response.json({ ok:true });
    if (String(url).endsWith('/v1/media/quote')) return Response.json({provider:'test',model:'music_v1',kind:'music',apiCost:100,serviceFee:20,rounding:0,total:120});
    if (String(url).endsWith('/v1/media')) return Response.json({audio:'stub'});
    throw Error('unexpected HTTP '+init?.method+' '+String(url));
  });
  let host = await createPluginHost(opts);
  try {
    const src = {market:'bgm'};
    const preview = await host.api.inspect(src);
    await host.api.install(src,preview.permissions,preview.target);
    fetcher.mockClear();
    const input = {kind:'music' as const, text:'음악', projectId:'project', durationSeconds:60, loop:true};
    const image = {prompt:'표지',adult:false,projectId:'project',idempotencyKey:'image-fixture'};
    await expect(host.images.generate(image)).rejects.toThrow('Grok');
    await expect(host.api.mediaQuote!(input)).rejects.toThrow('Grok');
    expect(fetcher).not.toHaveBeenCalled();
    await expect(host.images.generate({ prompt:'장면', adult:true, pluginId:'paid', conversationId:'talk',
      idempotencyKey:'chat-image' })).rejects.toThrow('Grok');
    expect(fetcher.mock.calls.some(([url]) => String(url).endsWith('/v1/images'))).toBe(false);
    conversation.provider = 'grok';
    await expect(host.images.generate({ prompt:'장면', adult:true, pluginId:'paid', conversationId:'talk',
      idempotencyKey:'chat-image' })).resolves.toMatchObject({ balance:2 });
    expect(resolveChatListing).toHaveBeenCalledWith('project-local');
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body))).toEqual({
      prompt:'장면',adult:true,pluginId:'paid',idempotencyKey:'chat-image' });
    manifest.rating = 'all';
    await host.api.projectTools!.setEnabled('project','/장면이미지',false);
    await expect(host.images.generate(image)).rejects.toThrow('꺼진');
    const order = await host.api.mediaQuote!(input);
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body))).toMatchObject({ projectId:'project', durationSeconds:60, loop:true });
    await host.api.projectTools!.setEnabled('project','/bgm',false);
    await expect(host.api.mediaGenerate!(order)).rejects.toThrow('꺼진');
    await host.api.projectTools!.setEnabled('project','/bgm',true);
    manifest.rating = '19';
    await expect(host.api.mediaGenerate!(order)).rejects.toThrow('Grok');
    manifest.rating = 'all';
    await expect(host.api.mediaGenerate!({...order,loop:false})).rejects.toThrow('견적');
    const generated = host.api.mediaGenerate!(order);
    await vi.waitFor(async () => expect(await host.api.management!.pendingConsent()).toBeTruthy());
    const firstUse = await host.api.management!.pendingConsent();
    expect(firstUse).toMatchObject({ installation: { source: 'bundled', author: preview.author.name, price: preview.price },
      run: { model: 'music_v1', operation:'music', quantity: '음악 최대 1곡', capKrw: 0, capCredits: 120 } });
    await host.api.management!.answerConsent(firstUse!.id, 'once');
    await expect(generated).resolves.toMatchObject({audio:'stub'});
    expect(await host.api.runHistory!()).toMatchObject([{ pluginId: 'bgm', milliwon: 0, usage: { credits: 120, songs: 0 } }]);
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body))).toMatchObject({ projectId:'project', durationSeconds:60,loop:true });
    await host.api.projectTools!.setEnabled('project','/bgm',false);
    host.close();
    host = await createPluginHost(opts);
    await expect(host.api.mediaQuote!(input)).rejects.toThrow('꺼진');
    await expect(host.api.mediaQuote!({...input,projectId:'missing'})).rejects.toThrow('프로젝트');
  } finally {host.close(); fetcher.mockRestore(); vi.unstubAllEnvs(); await rm(home,{recursive:true,force:true});}
});

test('only an unchanged host quote and a currently granted credit tool can spend', async () => {
  const home = await mkdtemp(join(tmpdir(), 'hosted-media-'));
  const plugin: InstalledPlugin = { id: 'bgm', dir: home, enabled: true, version: '1.1.0', trust: 'builtin',
    kind: 'remote-mcp', installedAt: 1, granted: { accounts: [], cost: 'credit', fs: { read: [], write: [] }, net: [], adult: false } };
  let current = plugin;
  const generate = vi.fn(async () => ({ audio: 'audio' }));
  const runs = hostedMediaRuns(home, {
    quote: async input => ({ provider: 'fake', model:'fake-model', kind:input.kind, apiCost: 100, serviceFee: 20, rounding: 0, total: 120 }), generate,
  }, async () => plugin, () => current);
  try {
    const order = await runs.mediaQuote({ kind: 'music', text: '피아노' });
    expect(generate).not.toHaveBeenCalled();
    await expect(runs.mediaGenerate({ ...order, quote: { ...order.quote, total: 1 } })).rejects.toThrow('견적');
    await expect(runs.mediaGenerate({ ...order, text: 'changed' })).rejects.toThrow('견적');
    current = { ...plugin, granted: { ...plugin.granted, cost: 'subscription' } };
    await expect(runs.mediaGenerate(order)).rejects.toThrow();
    expect(generate).not.toHaveBeenCalled();
    current = plugin;
    const results = await Promise.all([runs.mediaGenerate(order), runs.mediaGenerate(order)]);
    expect(results).toEqual([{ audio: 'audio' }, { audio: 'audio' }]);
    expect(generate).toHaveBeenCalledExactlyOnceWith(order);
  } finally { await rm(home, { recursive: true, force: true }); }
});

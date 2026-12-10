import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILTIN_PLUGIN_IDS, getLocale, LOCALES, SELECTABLE_LOCALES, setLocale } from '@opencharacter/core/studio';
import { loadBuiltins, PluginStore } from '@opencharacter/node/studio';
import { expect, test, vi } from 'vitest';
import { desktopMarket } from './plugin-market.ts';
import { createPluginHost } from './plugin-host.ts';

test('마켓 서버에 선택한 언어를 전달하고 다른 언어로 회신한 항목은 숨긴다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-market-locale-'));
  const originalLocale = getLocale();
  const { catalog } = desktopMarket(new PluginStore(home), async () => null,
    { OC_SERVER_URL: 'http://127.0.0.1:1234', OC_SERVER_BEARER: 'fixture' }, true);
  const fetchMarket = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
    expect(new URL(String(input)).searchParams.get('locale')).toBe(getLocale());
    return Response.json([{ pluginId: 'legacy' }, ...LOCALES.map(language => ({ language, pluginId: language }))]);
  });
  try {
    for (const language of LOCALES) {
      setLocale(language);
      expect((await catalog.market()).map(item => item.pluginId)).toEqual(language === 'ko' ? ['legacy', 'ko'] : [language]);
    }
    expect(fetchMarket).toHaveBeenCalledTimes(LOCALES.length);
    setLocale('ja');
    fetchMarket.mockResolvedValueOnce(Response.json({ pluginId: 'legacy', title: '원어판' }));
    await expect(catalog.detail('legacy')).rejects.toThrow();
    fetchMarket.mockResolvedValueOnce(Response.json({ pluginId: 'story', language: 'en' }));
    await expect(catalog.detail('story')).rejects.toThrow();
    fetchMarket.mockResolvedValueOnce(Response.json({ pluginId: 'story', language: 'ja', title: '物語' }));
    expect(await catalog.detail('story')).toMatchObject({ title: '物語' });
    setLocale('ko');
    fetchMarket.mockResolvedValueOnce(Response.json({ pluginId: 'legacy', title: '원어판' }));
    expect(await catalog.detail('legacy')).toMatchObject({ title: '원어판' });
  } finally {
    fetchMarket.mockRestore();
    setLocale(originalLocale);
    await rm(home, { recursive: true, force: true });
  }
});

test('설치 언어와 무관하게 12개 내장 플러그인의 정보와 명령이 현재 언어를 따른다', async () => {
  const originalLocale = getLocale();
  const home = await mkdtemp(join(tmpdir(), 'oc-plugin-locale-'));
  const root = join(import.meta.dirname, '../../../../plugins/builtin');
  const bundles = await loadBuiltins(root);
  const connections = async () => [{ id: 'chatgpt' as const, connected: true }];
  const host = await createPluginHost({ home, isolated: true, builtinDir: root, workerUrl: new URL(import.meta.url),
    pick: async () => null, connections, engine: { connections, getPack: async () => undefined },
    connector: id => ({ id, async *stream() { yield { type: 'done' }; } }) });
  const { api } = host;
  try {
    const targets = new Map<string, string>();
    for (const locale of SELECTABLE_LOCALES) {
      setLocale(locale);
      const market = await api.market();
      for (const b of bundles) {
        const { id } = b.manifest;
        const src = { market: id };
        const preview = await api.inspect(src);
        const command = locale === 'ko' ? b.manifest.command : '/' + b.skill.name;
        const copy = locale === 'ko' ? b.manifest : b.manifest.locales![locale]!;
        const display = { title: copy.name, command, description: b.skills[locale].description };
        expect(copy.demo?.before.trim()).toBeTruthy();
        expect(copy.demo?.after.trim()).toBeTruthy();
        expect(copy.releaseNote?.trim()).toBeTruthy();
        expect(new Set(LOCALES.map(language => b.skills[language].body)).size).toBe(3);
        expect(market.find(p => p.pluginId === id)).toMatchObject(display);
        expect(await api.detail(id)).toMatchObject({ ...display, demo: copy.demo, history: [{ note: copy.releaseNote }] });
        expect(preview).toMatchObject({ ...display, trust: 'builtin' });
        if (locale === 'ko') {
          targets.set(id, preview.target.digest);
          const installed = await api.install(src, preview.permissions, preview.target);
          const manifest = JSON.parse(await readFile(join(installed.dir, 'plugin.json'), 'utf8'));
          for (const file of b.skillFiles) expect(manifest.files[file]).toMatch(/^sha256-/);
        } else {
          expect(preview.target.digest).toBe(targets.get(id));
        }
        expect(await api.list()).toContainEqual(expect.objectContaining({ id, name: copy.name, command }));
        for (const alias of new Set([command, b.manifest.command, '/' + b.skill.name])) {
          const plan = await api.plan({ text: alias + ' test', refs: [], mentions: [], connection: 'chatgpt' });
          expect(plan.steps[0]?.pluginId).toBe(id);
          await api.cancel(plan.runId);
        }
      }
    }
    expect(targets.size).toBe(BUILTIN_PLUGIN_IDS.length);
    const projectTools = api.projectTools!;
    await projectTools.setEnabled('book', '/worldbuilder', false);
    const input = { projectId: 'book', refs: [], mentions: [], connection: 'chatgpt' as const };
    for (const [locale, message] of [
      ['ko', '프로젝트에서 꺼진 도구입니다.'],
      ['en', 'Tool is disabled for this project.'],
      ['ja', 'このプロジェクトではツールが無効です。'],
    ] as const) {
      setLocale(locale);
      for (const command of ['/worldbuilder', '/세계관빌더']) {
        await expect(api.plan({ ...input, text: command })).rejects.toThrow(message);
      }
    }
    setLocale('ko');
    expect(await projectTools.setEnabled('book', '/세계관빌더', true)).toEqual([]);
  } finally {
    setLocale(originalLocale);
    host.close();
    await rm(home, { recursive: true, force: true });
  }
});

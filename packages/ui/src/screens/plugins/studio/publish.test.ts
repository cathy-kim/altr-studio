import type { Pack, PluginApi } from '@opencharacter/core/studio';
import { expect, test, vi } from 'vitest';
import { setLocale } from '../../../i18n/index.ts';
import { publishChecks, publishWork, readPublishState, workLink, workStatuses } from './publish.ts';
import type { PublishValue } from './state/publish-input.ts';

const manifest = { id: 'work-1', version: '1.0.0', name: 'Work', kind: 'story' as const, creator: 'me', rating: 'all' as const, genres: ['romance' as const], price: 0, license: 'CC-BY-4.0', recommendedProviders: [], tags: [] };
const hero = { id: 'hero', name: 'Hero', persona: 'quiet keeper\nsecond line', speech: 's', greeting: 'hi', examples: [] };
function storyPack(extra: Partial<Pack['manifest']> = {}): Pack {
  return {
    manifest: { ...manifest, ...extra }, characters: [{ ...hero, portrait: 'assets/hero.png' }], lore: [{ id: 'w', keys: ['w'], content: 'base lore' }],
    story: {
      variables: [],
      episodes: [
        { id: 'e1', title: 'One', goal: 'g1', advanceWhen: 'a1', cg: { image: 'assets/e1.png' } },
        { id: 'e2', title: 'Two', goal: 'g2', advanceWhen: 'a2', sceneId: 's2', hook: 'h2' },
        { id: 'endA', title: 'Stay', goal: 'gA', advanceWhen: 'x', sceneId: 'sA' },
        { id: 'endB', title: 'Leave', goal: 'gB', advanceWhen: 'y', sceneId: 'sB' },
      ],
      scenes: [
        { id: 's2', title: 'S2', header: 'h', cast: ['hero'], next: ['sA', 'sB'], artStyle: 'watercolor' },
        { id: 'sA', title: 'SA', header: 'h', cast: ['hero'], artStyle: 'watercolor' },
        { id: 'sB', title: 'SB', header: 'h', cast: ['hero'], artStyle: 'ink' },
      ],
    },
  };
}
const url = (path: string) => 'oc-asset://work-1/' + path;

const tools = { packCommand: vi.fn(async (id: string) => '/' + id), packMarketLicense: () => 'personal' as const };
const value: PublishValue = { title: 'Work', listing: { visibility: 'unlisted' }, price: { mode: 'free' }, rating: 'all', genres: ['romance'], sellerSteps: false };
function api(over: Partial<PluginApi> & { register?: PluginApi['author']['register'] } = {}): PluginApi {
  const { register, ...rest } = over;
  return { draftPreviewUrl: async () => 'https://market.test/plugin-preview',
    author: { register: register ?? vi.fn(async () => ({ pluginId: 'work-1' })), ledger: async () => [] }, ...rest } as unknown as PluginApi;
}

test('the preview link is the market preview page with the work in the hash, and only for unlisted or public works', () => {
  const link = workLink('https://market.test/plugin-preview', storyPack(), 'public', '/work-1');
  expect(link).toMatch(/^https:\/\/market\.test\/plugin-preview#/);
  expect(new URLSearchParams(new URL(link ?? '').hash.slice(1)).get('id')).toBe('work-1');
  expect(workLink('https://market.test/plugin-preview', storyPack(), 'private', '/work-1')).toBeUndefined();
  expect(workLink(null, storyPack(), 'public', '/work-1')).toBeUndefined();
});

test('publish registers the pack with the picked listing, price and rating and returns the link', async () => {
  const register = vi.fn(async () => ({ pluginId: 'work-1' }));
  const outcome = await publishWork(api({ register }), tools, storyPack(), { ...value, rating: '19' });
  expect(register).toHaveBeenCalledWith(expect.objectContaining({ localPackId: 'work-1', originConfirmed: true, licenseConfirmed: true, authorFromAccount: true, adultConfirmed: true,
    manifest: expect.objectContaining({ name: 'Work', listing: { visibility: 'unlisted' }, price: { mode: 'free' }, permissions: expect.objectContaining({ adult: true }) }) }));
  expect(outcome.link).toContain('plugin-preview#');
  const save = vi.fn(async () => undefined);
  await publishWork({ ...api({ register }), editor: { save } } as unknown as PluginApi, tools, storyPack(), { ...value, rating: '15' });
  expect(save).toHaveBeenCalledWith('work-1', { section: 'rating', previous: 'all', value: '15' });
  save.mockClear();
  await publishWork({ ...api({ register }), editor: { save } } as unknown as PluginApi, tools, storyPack(), value);
  expect(save).not.toHaveBeenCalled();
  expect(await publishWork(api({ register }), tools, storyPack(), { ...value, listing: { visibility: 'private' } })).toEqual({});
  expect(await publishWork(api({ register: vi.fn(async () => ({ pluginId: 'work-1', status: 'pending_review' as const })) }), tools, storyPack(), value)).toEqual({});
});

test('the work is published only when the author works list names it; the listing gives the visibility', async () => {
  const summary = (ids: string[]) => async () => ({ grossKrw: 0, earnedMilliwon: 0, newReviews: 0, works: ids.map(id => ({ id, title: id, adult: false, purchaseCount: 0, creditTurns: 0, rating: null, earnedMilliwon: 0 })) });
  const detail = vi.fn(async () => ({ listing: { visibility: 'unlisted' } }));
  expect(await readPublishState(api({ authorSummary: summary(['other']), detail } as unknown as Partial<PluginApi>), tools, storyPack(), '2026-12')).toEqual({ live: false });
  expect(detail).not.toHaveBeenCalled();
  const state = await readPublishState(api({ authorSummary: summary(['work-1']), detail } as unknown as Partial<PluginApi>), tools, storyPack(), '2026-12');
  expect(state).toMatchObject({ live: true, visibility: 'unlisted' });
  expect(state.link).toContain('plugin-preview#');
});

test('the checklist covers cover and tagline, the story line with its endings, and the preview', () => {
  const missing = publishChecks(storyPack(), false);
  expect(missing.map(c => [c.id, c.ok])).toEqual([['cover', false], ['flow', true], ['previewed', false]]);
  expect(missing[2]?.preview).toBe(true);
  // "N화와 결말 M개": the episodes count is the main line the flow tab shows, without the endings.
  setLocale('ko');
  expect(missing.find(c => c.id === 'flow')?.label).toBe('2화와 결말 2개가 이어져 있어요');
  const ready = publishChecks(storyPack({ cover: 'assets/c.png', tagline: 'line' }), true);
  expect(ready.every(c => c.ok)).toBe(true);
  const noEnding = { ...storyPack(), story: { variables: [], episodes: [{ id: 'e1', title: 'One', goal: 'g', advanceWhen: 'a' }, { id: 'e2', title: 'Two', goal: 'g', advanceWhen: 'a' }] } };
  expect(publishChecks(noEnding, true).find(c => c.id === 'flow')?.ok).toBe(false);
  const chat: Pack = { ...storyPack({ kind: 'character' }), story: undefined, characters: [{ ...hero, arcs: [{ id: 'a1', text: 'friends', when: 'trust >= 10' }] } as unknown as Pack['characters'][number]] };
  expect(publishChecks(chat, true).find(c => c.id === 'arcs')?.ok).toBe(true);
});

test('work statuses: only the author works are published, a priced listing is selling, a market error leaves drafts', async () => {
  const detail = vi.fn(async (id: string) => ({ price: { mode: id === 'paid' ? 'once' : 'free' } }));
  const api = { authorSummary: vi.fn(async () => ({ works: [{ id: 'paid' }, { id: 'free' }, { id: 'other' }] })), detail } as unknown as PluginApi;
  expect(await workStatuses(api, ['paid', 'free', 'draft'], '2026-12')).toEqual({ paid: 'selling', free: 'published' });
  expect(detail).not.toHaveBeenCalledWith('other');
  const offline = { authorSummary: vi.fn(async () => { throw new Error('offline'); }), detail } as unknown as PluginApi;
  expect(await workStatuses(offline, ['paid'], '2026-12')).toEqual({});
});

test('register 가 실패하면 먼저 저장한 등급을 원래 등급으로 되돌리고 실패를 그대로 알린다', async () => {
  const pack = storyPack();
  const ratings: string[] = [pack.manifest.rating];
  const save = vi.fn(async (_id: string, edit: { section: string; previous: string; value: string }) => {
    expect(edit.previous).toBe(ratings.at(-1));
    ratings.push(edit.value);
  });
  const register = vi.fn(async () => { throw new Error('seller_check_canceled'); });
  await expect(publishWork({ ...api({ register }), editor: { save } } as unknown as PluginApi, tools, pack, { ...value, rating: '15' })).rejects.toThrow('seller_check_canceled');
  expect(ratings).toEqual([pack.manifest.rating, '15', pack.manifest.rating]);
});

test('register 가 성공하면 고른 등급이 남는다', async () => {
  const pack = storyPack();
  const save = vi.fn(async () => undefined);
  await publishWork({ ...api(), editor: { save } } as unknown as PluginApi, tools, pack, { ...value, rating: '15' });
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(pack.manifest.id, { section: 'rating', previous: pack.manifest.rating, value: '15' });
});

test('고른 장르는 묶기 전에 팩(manifest.genres)에 저장하고, 같으면 저장하지 않으며 register 가 실패해도 남는다', async () => {
  const { genres: _none, ...bare } = storyPack().manifest;
  const pack: Pack = { ...storyPack(), manifest: bare };
  const order: string[] = [];
  const save = vi.fn(async (_id: string, edit: { section: string }) => { order.push(edit.section); });
  const register = vi.fn(async () => { order.push('register'); return { pluginId: 'work-1' }; });
  await publishWork({ ...api({ register }), editor: { save } } as unknown as PluginApi, tools, pack, { ...value, genres: ['romance', 'rofan'] });
  expect(save).toHaveBeenCalledWith('work-1', { section: 'genres', previous: [], value: ['romance', 'rofan'] });
  expect(order).toEqual(['genres', 'register']);
  save.mockClear();
  await publishWork({ ...api({ register }), editor: { save } } as unknown as PluginApi, tools, storyPack(), value);
  expect(save).not.toHaveBeenCalled();
  const failing = vi.fn(async () => { throw new Error('server down'); });
  await expect(publishWork({ ...api({ register: failing }), editor: { save } } as unknown as PluginApi, tools, storyPack(), { ...value, genres: ['bl'] })).rejects.toThrow('server down');
  expect(save.mock.calls.map(call => call[1])).toEqual([{ section: 'genres', previous: ['romance'], value: ['bl'] }]);
});

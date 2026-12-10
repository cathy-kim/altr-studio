import { productionBrief, productionDefaults, type Pack } from '@opencharacter/core/studio';
import { getLocale } from '../../../i18n/index.ts';
import { expect, test } from 'vitest';
import type { PackSummary } from '@opencharacter/core/studio';
import { accountNameOf, draftFromRequest, exampleArtStyles, homeExample, homeWork, mixExamples, summaryExample, welcomeDemo } from './studio-model.ts';

const manifest = { id: 'work-1', version: '1.0.0', name: 'Work', kind: 'story' as const, creator: 'me', rating: 'all' as const, price: 0, license: 'CC-BY-4.0', recommendedProviders: [], tags: [] };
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

test('an example pack becomes a grid card: kind, episode count, cover and its tagline as the sentence to follow', () => {
  const card = homeExample(storyPack({ tagline: 'one line idea', cover: 'assets/cover.png' }), url);
  expect(card).toEqual({ id: 'work-1', title: 'Work', kind: 'story', count: 4, image: 'oc-asset://work-1/assets/cover.png', recipe: 'one line idea' });
  expect(homeExample(storyPack({ format: 'vn' }), url)).toMatchObject({ kind: 'vn', recipe: 'quiet keeper', image: 'oc-asset://work-1/assets/hero.png' });
  const chat = { ...storyPack({ kind: 'character' }), story: undefined };
  expect(homeExample(chat, url).kind).toBe('chat');
});

test('art styles come from the example scenes without repeats', () => {
  expect(exampleArtStyles([storyPack(), storyPack()])).toEqual(['watercolor', 'ink']);
});

test('the welcome demo reads the example pack: cast, counts, scenes and lines', () => {
  const demo = welcomeDemo(storyPack({ tagline: 'one line idea', cover: 'assets/cover.png' }), url);
  expect(demo).toMatchObject({
    title: 'Work', prompt: 'one line idea', cast: 'Hero', episodes: 4, endings: 2, cover: 'oc-asset://work-1/assets/cover.png',
    portrait: 'oc-asset://work-1/assets/hero.png', edited: 'h2', choice: 'a2', lineBefore: 'g2', lineAfter: 'gA',
  });
  expect(demo?.scenes).toEqual([{ title: 'One', image: 'oc-asset://work-1/assets/e1.png' }, { title: 'Two' }, { title: 'Stay' }]);
  expect(demo?.request.length).toBeGreaterThan(0);
  expect(welcomeDemo({ ...storyPack(), story: { variables: [], episodes: [{ id: 'e1', title: 'One', goal: 'g', advanceWhen: 'a' }] } }, url)).toBeUndefined();
});

const request = { text: 'A rainy bookshop\nmore', kind: 'story' as const, askFirst: false, provider: 'claude', references: [] };

test('the kind decides the draft: chat makes a character, vn a visual novel story, world puts the sentence in the lore', () => {
  expect(draftFromRequest({ ...request, kind: 'chat' })).toMatchObject({ kind: 'character', genre: 'chat', name: 'A rainy bookshop', provider: 'claude' });
  expect(draftFromRequest({ ...request, kind: 'vn' })).toMatchObject({ kind: 'story', format: 'vn', genre: 'vn' });
  expect(draftFromRequest(request)).not.toHaveProperty('format');
  expect(draftFromRequest({ ...request, kind: 'world' })).toMatchObject({ kind: 'story', genre: 'world', lore: 'A rainy bookshop\nmore' });
  expect(draftFromRequest({ ...request, kind: 'auto' }).genre).toBe('story');
});

test('art style, reference text and the base work go into the draft lore', () => {
  const draft = draftFromRequest({ ...request, artStyle: 'watercolor' }, { references: ['notes body'], base: storyPack() });
  expect(draft.lore).toContain('watercolor');
  expect(draft.lore).toContain('notes body');
  expect(draft.lore).toContain('base lore');
  expect(draft.lore).toContain('Hero: quiet keeper');
});

test('a library summary becomes a card without reading the pack, and the grid mixes kinds up to the limit', () => {
  const summary = { id: 'ex', name: 'Ex', kind: 'story' as const, format: 'vn' as const, rating: 'all' as const, tags: [], tagline: 'line', coverPath: 'assets/c.png', characters: [], local: true };
  expect(summaryExample(summary, url)).toEqual({ id: 'ex', title: 'Ex', kind: 'vn', recipe: 'line', image: 'oc-asset://work-1/assets/c.png' });
  const card = (id: string, kind: 'story' | 'chat') => ({ id, title: id, kind, recipe: id });
  const mixed = mixExamples([card('s1', 'story'), card('s2', 'story'), card('s3', 'story'), card('c1', 'chat'), card('c2', 'chat')], 4);
  expect(mixed.map(e => e.id)).toEqual(['s1', 'c1', 's2', 'c2']);
  expect(mixExamples([card('s1', 'story')], 4)).toHaveLength(1);
});

test('answers asked before making follow the request in the draft while the name stays the first line', () => {
  const draft = draftFromRequest({ text: 'A keeper\nof a lighthouse', kind: 'story', askFirst: true, provider: 'claude', references: [],
    answers: [{ question: 'Length', answer: 'Short' }, { question: 'Tone', answer: 'Calm' }] });
  expect(draft.name).toBe('A keeper');
  expect(draft.role).toBe('A keeper\nof a lighthouse\nLength: Short\nTone: Calm');
  expect(draft.persona).toBe(draft.role);
  const world = draftFromRequest({ text: 'Market town', kind: 'world', askFirst: true, provider: 'claude', references: [], answers: [{ question: 'Tone', answer: 'Calm' }] });
  expect(world.kind).toBe('story');
  expect(world.lore).toContain('Market town\nTone: Calm');
});

test('a home work carries its market status and keeps draft without one', () => {
  const summary = { id: 'p', name: 'P', kind: 'character', characters: [] } as unknown as PackSummary;
  expect(homeWork(summary).status).toBe('draft');
  expect(homeWork(summary, 'oc-asset://pack/p/cover.png', 'selling')).toEqual({ id: 'p', title: 'P', kind: 'chat', status: 'selling', cover: 'oc-asset://pack/p/cover.png' });
});

test('the account name is the email part before @', () => {
  expect(accountNameOf('journey-seller@example.invalid')).toBe('journey-seller');
  expect(accountNameOf('plain')).toBe('plain');
});

test('the confirmed production settings follow the request as one block the create run keeps to', () => {
  const request = { text: 'A tsundere rival', kind: 'vn' as const, askFirst: false, provider: 'claude', references: [] };
  const production = productionDefaults('vn', 'romance');
  const draft = draftFromRequest({ ...request, production });
  expect(draft.persona).toBe('A tsundere rival\n' + productionBrief(production, getLocale()));
  expect(draft.role).toBe(draft.persona);
  expect(draftFromRequest(request).persona).toBe('A tsundere rival');
});

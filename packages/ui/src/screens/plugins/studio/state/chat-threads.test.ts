import { beforeEach, expect, test } from 'vitest';
import { productionDefaults } from '@opencharacter/core/studio';
import { setLocale } from '../../../../i18n/index.ts';
import { storyPack, chatPack } from '../preview/preview.fixture.ts';
import type { SeedTurn } from '../chat/chat-model.ts';
import { compactTurns, creationFallback, creationOf, creationSeed, forkTurns, loadThreads, rememberCreation, saveThread, threadSummaries, threadTitle, untimed } from './chat-threads.ts';

const turn = (id: string, text: string): SeedTurn => ({ id, input: [text], steps: [], startedAt: 0, endedAt: 1000, answer: 'ok' });

beforeEach(() => { localStorage.clear(); setLocale('en'); });

test('conversations are kept per work, newest first, and empty ones are not kept', () => {
  saveThread('w1', { id: 'a', updatedAt: 1, turns: [turn('t1', 'first')] });
  saveThread('w1', { id: 'b', updatedAt: 2, turns: [turn('t2', 'second')] });
  saveThread('w1', { id: 'c', updatedAt: 3, turns: [] });
  saveThread('w2', { id: 'z', updatedAt: 1, turns: [turn('t9', 'other work')] });
  expect(loadThreads('w1').map(x => x.id)).toEqual(['b', 'a']);
  const list = threadSummaries(loadThreads('w1'), 'b', 2 * 86_400_000);
  expect(list).toEqual([{ id: 'a', title: 'first', when: expect.any(String) }]);
});

test('a fork keeps the turns up to the one it starts from; compact keeps the last two', () => {
  const turns = [turn('1', 'a'), turn('2', 'b'), turn('3', 'c')];
  expect(forkTurns(turns, '2').map(x => x.id)).toEqual(['1', '2']);
  expect(compactTurns(turns).map(x => x.id)).toEqual(['2', '3']);
});

test('the first turn of a new work shows the request, its time, the pictures and a record card', () => {
  rememberCreation('w1', { text: 'A small bookshop story', startedAt: 1000, endedAt: 73_000 });
  const record = creationOf('w1')!;
  const seed = creationSeed(storyPack(), record, p => 'oc://' + p);
  expect(seed.input).toEqual(['A small bookshop story']);
  expect(seed.endedAt - seed.startedAt).toBe(72_000);
  expect(seed.images).toEqual(['oc://assets/s2.png', 'oc://assets/stay.png']);
  expect(seed.fixed).toBe(true);
  expect(seed.changes?.length).toBeGreaterThan(0);
  expect(seed.changes?.every(c => c.before === '' && c.applied)).toBe(true);
  expect(seed.steps.length).toBe(3);
  const chat = creationSeed(chatPack(), record, p => p);
  expect(chat.images).toHaveLength(4);
  expect(creationOf('none')).toBeNull();
  expect(record.askFirst).toBeUndefined();
  rememberCreation('w2', { text: 'Ask me first', startedAt: 1, endedAt: 2, askFirst: true });
  expect(creationOf('w2')).toEqual({ text: 'Ask me first', startedAt: 1, endedAt: 2, askFirst: true });
});

test('a work made elsewhere opens with what it is about as an untimed first turn, and its conversations are titled by the first real request', () => {
  const pack = chatPack();
  const record = creationFallback(pack);
  expect(record.text).toBe(pack.manifest.tagline?.trim() || pack.manifest.name);
  const seed = creationSeed(pack, record, p => p);
  expect(untimed(seed)).toBe(true);
  expect(untimed(turn('t1', 'x'))).toBe(false);
  expect(threadTitle({ id: 'a', updatedAt: 1, turns: [seed, turn('t1', 'Make her warmer')] })).toBe('Make her warmer');
  expect(threadTitle({ id: 'b', updatedAt: 1, turns: [seed] })).toBe(seed.input.join(' '));
  expect(creationFallback({ ...pack, manifest: { ...pack.manifest, tagline: '  ' } }).text).toBe(pack.manifest.name);
});

test('a work made from the production card keeps the settings, and its first turn names the gaps and the picture slots', () => {
  const spec = { ...productionDefaults('character', 'romance'), imageSource: 'upload' as const };
  rememberCreation('w3', { text: 'A tsundere rival', startedAt: 1, endedAt: 2, production: spec });
  const record = creationOf('w3')!;
  expect(record.production).toEqual(spec);
  // The fixture's hero has one opening set and no examples against the card's 3 and 4.
  // The slots are the canvas's empty tiles: the hero's six faces are drawn, so the first scene and the cover wait.
  const seed = creationSeed(chatPack(), record, p => p);
  expect(seed.answer).toContain('Some parts differ from the production settings: opening sets 3→1, example exchanges 4→0.');
  expect(seed.answer).toContain('2 picture slots are left empty.');
  const later = creationSeed(chatPack(), { ...record, production: { ...spec, imageSource: 'later' } }, p => p);
  expect(later.answer).toContain('2 picture slots are kept for later.');
  const bare = { ...chatPack(), characters: chatPack().characters.map(({ expressions: _e, ...c }) => c) };
  expect(creationSeed(bare, record, p => p).answer).toContain('8 picture slots are left empty.');
  const ai = creationSeed(chatPack(), { ...record, production: { ...spec, imageSource: 'ai' } }, p => p);
  expect(ai.answer).not.toContain('picture slots');
  // A broken stored value is dropped, not trusted.
  localStorage.setItem([...Object.keys(localStorage)].find(k => k.includes('w3'))!, JSON.stringify({ text: 'x', startedAt: 1, endedAt: 2, production: { format: 'world' } }));
  expect(creationOf('w3')).toEqual({ text: 'x', startedAt: 1, endedAt: 2 });
});

test('a hand-filled visual novel counts a scene background once, not again as the episodes that show it', () => {
  const base = storyPack();
  const bare = { ...base, manifest: { ...base.manifest, format: 'vn' as const, cover: 'c.png' },
    characters: base.characters.map(({ expressions: _e, portrait: _p, ...c }) => c),
    story: { ...base.story!, scenes: base.story!.scenes!.map(({ background: _b, ...s }) => s), episodes: base.story!.episodes.map(({ cg: _c, ...e }) => e) } };
  const spec = { ...productionDefaults('vn', 'romance'), imageSource: 'upload' as const };
  const scenes = bare.story.scenes.length;
  const loose = bare.story.episodes.filter(e => !e.sceneId || !bare.story.scenes.some(s => s.id === e.sceneId)).length;
  const seed = creationSeed(bare, { text: 'vn', startedAt: 1, endedAt: 2, production: spec }, p => p);
  expect(seed.answer).toContain((6 * bare.characters.length + scenes + loose) + ' picture slots are left empty.');
});

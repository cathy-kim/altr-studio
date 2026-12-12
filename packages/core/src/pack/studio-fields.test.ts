import { expect, test } from 'vitest';
import type { Pack } from '@brnd-corp/altr-pack';
import { readStudioText, studioChangePath, studioTextPaths, writeStudioText } from './studio-fields.ts';

const pack: Pack = {
  manifest: { id: 'shop', version: '1', name: 'Shop', kind: 'story', creator: 'a', rating: 'all', price: 0, license: 'unknown', recommendedProviders: [], tags: [] },
  characters: [{ id: 'seoha', name: 'Seoha', persona: 'Keeps the shop.', speech: 'Short.', greeting: 'Hi.', examples: [],
    arcs: [{ id: 'near', var: 'trust', min: 0, max: 50, text: 'Polite.' }] }],
  lore: [{ id: 'town', keys: ['town'], content: 'A small town.' }],
  story: {
    variables: [{ id: 'trust', label: 'Trust', initial: 10, min: 0, max: 100 }],
    episodes: [{ id: 'e1', title: 'One', goal: 'Meet.', advanceWhen: 'Borrows a book.', sceneId: 's1' }],
    scenes: [{ id: 's1', title: 'Shop', header: 'Inside the shop.', cast: ['seoha'] }],
  },
};

test('every text place of the pack reads back by its path', () => {
  const paths = studioTextPaths(pack);
  expect(paths).toEqual(expect.arrayContaining(['characters/seoha/persona', 'episodes/e1/goal', 'episodes/e1/advanceWhen', 'scenes/s1/header',
    'lore/town/content', 'variables/trust/label', 'arcs/seoha/near/text']));
  expect(readStudioText(pack, 'episodes/e1/goal')).toBe('Meet.');
  expect(readStudioText(pack, 'arcs/seoha/near/text')).toBe('Polite.');
  expect(readStudioText(pack, 'episodes/nope/goal')).toBeUndefined();
});

test('a write changes only its section and refuses an empty required field', () => {
  const next = writeStudioText(pack, 'episodes/e1/goal', 'Meet again.');
  expect(next?.story?.episodes[0]?.goal).toBe('Meet again.');
  expect(next?.characters).toBe(pack.characters);
  expect(next?.lore).toBe(pack.lore);
  expect(writeStudioText(pack, 'episodes/e1/goal', '')).toBeNull();
  // An optional text may be emptied: the field is dropped.
  const cleared = writeStudioText({ ...pack, story: { ...pack.story!, episodes: [{ ...pack.story!.episodes[0]!, body: 'Text.' }] } }, 'episodes/e1/body', '');
  expect(cleared).not.toBeNull();
  expect(cleared?.story?.episodes[0]?.body).toBeUndefined();
  expect(writeStudioText(pack, 'lore/town/content', 'Big city.')?.lore[0]?.content).toBe('Big city.');
  expect(writeStudioText(pack, 'nothing/here', 'x')).toBeNull();
});

test('the choice line of an episode is an optional text place', () => {
  expect(studioTextPaths(pack)).toContain('episodes/e1/choice');
  expect(readStudioText(pack, 'episodes/e1/choice')).toBe('');
  const written = writeStudioText(pack, 'episodes/e1/choice', 'May I borrow this?');
  expect(written?.story?.episodes[0]?.choice).toBe('May I borrow this?');
  expect(written?.characters).toBe(pack.characters);
  const cleared = written && writeStudioText(written, 'episodes/e1/choice', '  ');
  expect(cleared).not.toBeNull();
  expect(cleared?.story?.episodes[0] && 'choice' in cleared.story.episodes[0]).toBe(false);
});

test('an old change without a path points at the character field', () => {
  expect(studioChangePath({ characterId: 'seoha', field: 'speech', before: '', after: 'x' })).toBe('characters/seoha/speech');
  expect(studioChangePath({ path: 'episodes/e1/goal', before: '', after: 'x' })).toBe('episodes/e1/goal');
  expect(studioChangePath({ before: '', after: 'x' })).toBeUndefined();
});

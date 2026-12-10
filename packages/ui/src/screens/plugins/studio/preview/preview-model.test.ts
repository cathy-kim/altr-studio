import { expect, test } from 'vitest';
import { afterPlay, packToPreview, stageAt } from './preview-model.ts';
import { chatPack, storyPack } from './preview.fixture.ts';

test('a story pack reads as scenes with branch choices, a meter, and a restart at each ending', () => {
  const s = packToPreview(storyPack());
  if (s?.kind !== 'story') throw new Error('expected story');
  expect(s.meter).toEqual({ id: 'trust', label: 'Trust', initial: 30, min: 0, max: 100 });
  // Endings carry no episode number: "N화" counts the main line only, as the flow tab, canvas and publish check do.
  expect(s.scenes.map(x => [x.episodeId, x.number, x.who])).toEqual([['e1', 1, 'Hero'], ['e2', 2, 'Hero'], ['endA', undefined, 'Hero'], ['endB', undefined, 'Hero']]);
  expect(s.scenes[0]?.line).toBe('First line.');
  expect(s.scenes[0]?.image).toBe('assets/hero.png');
  // Along the line a choice reads as this episode's condition; into a branch, as the branch's own condition.
  expect(s.scenes[0]?.choices).toEqual([{ label: 'a1', to: 1, delta: 15 }]);
  expect(s.scenes[1]?.image).toBe('assets/s2.png');
  expect(s.scenes[1]?.choices).toEqual([{ label: 'trust >= 60', to: 2, delta: 15 }, { label: 'trust < 60', to: 3, delta: 5 }]);
  expect(s.scenes[2]?.image).toBe('assets/stay.png');
  expect(s.scenes[2]?.choices).toEqual([{ label: '', to: null, delta: 0 }]);
});

test('a choice line on the target episode replaces the condition sentence on the choice button', () => {
  const base = storyPack();
  const story = base.story!;
  const pack = { ...base, story: { ...story, episodes: story.episodes.map(e => e.id === 'e2' ? { ...e, choice: 'Come inside.' } : e.id === 'endB' ? { ...e, choice: 'Say goodbye.' } : e) } };
  const s = packToPreview(pack);
  if (s?.kind !== 'story') throw new Error('expected story');
  expect(s.scenes[0]?.choices).toEqual([{ label: 'Come inside.', to: 1, delta: 15 }]);
  // A branch without a choice line keeps its condition; one with a line shows the line.
  expect(s.scenes[1]?.choices).toEqual([{ label: 'trust >= 60', to: 2, delta: 15 }, { label: 'Say goodbye.', to: 3, delta: 5 }]);
});

test('a character pack reads as a chat with expressions, the relation meter and stages', () => {
  const s = packToPreview(chatPack());
  if (s?.kind !== 'chat') throw new Error('expected chat');
  expect(s.greeting).toBe('Hello there');
  expect(s.faces.shy).toBe('assets/shy.png');
  expect(s.meter?.id).toBe('close');
  expect(stageAt(s.stages, 20)?.text).toBe('Stranger');
  expect(stageAt(s.stages, 55)?.text).toBe('Friend');
});

test('AI play lands on the last episode a turn named and takes the meter value it set', () => {
  const s = packToPreview(storyPack());
  if (s?.kind !== 'story') throw new Error('expected story');
  const at = afterPlay(s, [{ episodeId: 'e2', variables: { trust: 50 } }, { episodeId: 'endA', variables: { trust: 140 } }, { variables: { other: 1 } }], { index: 0, value: 30 });
  expect(at).toEqual({ index: 2, value: 100 });
  expect(afterPlay(s, [], { index: 1, value: 40 })).toEqual({ index: 1, value: 40 });
});

test('a pack without a story or characters has nothing to preview', () => {
  expect(packToPreview({ ...storyPack(), story: undefined })).toBeNull();
  expect(packToPreview({ ...chatPack(), characters: [] })).toBeNull();
});

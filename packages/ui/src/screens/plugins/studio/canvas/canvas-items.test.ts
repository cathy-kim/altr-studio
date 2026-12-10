import type { PackAudioTrack } from '@opencharacter/core/studio';
import { expect, test } from 'vitest';
import { setLocale } from '../../../../i18n/index.ts';
import { chatPack, storyPack } from '../preview/preview.fixture.ts';
import { canvasModel } from './canvas-items.ts';

test('a story work shows the person, one picture per episode with art, the cover and the music', () => {
  setLocale('en');
  const pack = { ...storyPack(), manifest: { ...storyPack().manifest, cover: 'assets/cover.png' } };
  const tracks: PackAudioTrack[] = [{ id: 'rain', title: 'Rain', sceneId: 's2', loop: true, kind: 'bgm', url: 'oc://audio/rain.mp3' }];
  const { items, targets } = canvasModel(pack, p => 'oc://' + p, tracks);
  const frames = items.filter(i => i.kind === 'frame').map(i => i.id);
  expect(frames).toEqual(['frame:cast:hero', 'frame:scenes', 'frame:cover', 'frame:music']);
  expect(items.find(i => i.id === 'tile:cast:hero')?.src).toBe('oc://assets/hero.png');
  expect(items.filter(i => i.id.startsWith('tile:e') || i.id.startsWith('tile:end')).map(i => i.id)).toEqual(['tile:e2', 'tile:endA']);
  expect(targets.get('tile:e2')).toEqual({ type: 'episode', id: 'e2', number: 2 });
  // An ending is not one more numbered episode: its tile reads as its title, the same count the flow tab shows.
  expect(targets.get('tile:endA')).toEqual({ type: 'episode', id: 'endA' });
  expect(items.find(i => i.id === 'tile:endA')?.label).toBe('Stay');
  expect(items.find(i => i.id === 'audio:rain')).toMatchObject({ kind: 'audio', label: 'Rain', meta: 'S2' });
  expect(items.find(i => i.id === 'frame:music')?.meta).toContain('1');
});

test('a character work shows the main picture and the six expressions', () => {
  setLocale('en');
  const { items, targets } = canvasModel(chatPack(), p => p);
  const faces = items.filter(i => i.id.startsWith('tile:face:hero:'));
  expect(faces).toHaveLength(6);
  expect(targets.get('tile:face:hero:shy')).toEqual({ type: 'character', id: 'hero', expression: 'shy' });
  expect(items.find(i => i.id === 'frame:cast:hero')?.meta).toContain('6');
});

test('a person without expressions still shows six empty face slots, and a work without music shows an empty music row', () => {
  setLocale('en');
  const { items, targets } = canvasModel(storyPack(), p => p, []);
  const faces = items.filter(i => i.id.startsWith('tile:face:hero:'));
  expect(faces.map(f => f.label)).toEqual(['Calm', 'Smile', 'Sad', 'Angry', 'Shy', 'Surprise']);
  expect(faces.every(f => f.empty === true && f.src === undefined)).toBe(true);
  expect(targets.get('tile:face:hero:sad')).toEqual({ type: 'character', id: 'hero', expression: 'sad' });
  expect(items.find(i => i.id === 'frame:cast:hero')?.meta).toMatch(/1.*0/);
  const music = items.find(i => i.id === 'audio:none');
  expect(music).toMatchObject({ kind: 'audio', empty: true, label: 'No music yet' });
  expect(items.find(i => i.id === 'frame:music')?.meta).toContain('0');
});

test('with slots, a work with no pictures still lays out empty tiles for every face, every episode and the cover', () => {
  setLocale('en');
  const bare = { ...chatPack(), characters: chatPack().characters.map(({ expressions: _e, portrait: _p, ...c }) => c) };
  expect(canvasModel(bare, p => p).items.filter(i => i.kind === 'tile')).toEqual([]);
  const { items, targets } = canvasModel(bare, p => p, [], { slots: true });
  const empty = items.filter(i => i.kind === 'tile' && i.empty).map(i => i.id);
  expect(empty).toEqual([
    ...['calm', 'smile', 'sad', 'angry', 'shy', 'surprise'].map(e => 'tile:face:hero:' + e), 'tile:e1', 'tile:cover',
  ]);
  expect(targets.get('tile:cover')).toEqual({ type: 'cover' });
  expect(targets.get('tile:e1')).toMatchObject({ type: 'episode', id: 'e1' });
});

test('a visual novel shows one background tile per scene; with slots a scene with no background is an empty tile', () => {
  setLocale('en');
  const base = storyPack();
  const vn = { ...base, manifest: { ...base.manifest, format: 'vn' as const }, story: { ...base.story!, scenes: base.story!.scenes!.map((s, i) => (i === 0 ? { ...s, background: 'assets/bg.png' } : { ...s, background: undefined })) } };
  const plain = canvasModel(vn, p => p);
  expect(plain.items.filter(i => i.id.startsWith('tile:bg:')).map(i => i.src)).toEqual(['assets/bg.png']);
  const first = vn.story.scenes[0]!.id;
  expect(plain.targets.get('tile:bg:' + first)).toEqual({ type: 'background', id: first });
  const slots = canvasModel(vn, p => p, [], { slots: true });
  expect(slots.items.filter(i => i.id.startsWith('tile:bg:') && i.empty)).toHaveLength(vn.story.scenes.length - 1);
  expect(canvasModel(base, p => p).items.some(i => i.id === 'frame:backgrounds')).toBe(false);
});

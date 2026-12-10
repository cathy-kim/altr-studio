import { expect, test } from 'vitest';
import { setLocale } from '../../../../i18n/index.ts';
import { storyPack } from '../preview/preview.fixture.ts';
import { storyLook } from '../flow/story-look.ts';
import { packToFlow, type FlowNode } from './flow-graph.ts';
import { episodeVersions, firstClause, nodePlaces, nodeValues, parseVarRange, setNodeField } from './node-fields.ts';
import { applyRecords, changeRecords, packEdits, recordsUnder } from './pack-changes.ts';

const node = (id: string): FlowNode => {
  const found = packToFlow(storyPack()).nodes.find(n => n.id === id);
  if (!found) throw new Error(id);
  return found;
};

test('an episode node form reads its scene, goal, script and condition from the pack', () => {
  const pack = storyPack();
  expect(nodeValues(pack, node('ep:e2'))).toMatchObject({ prompt: 'h', summary: 'Second goal', cond: 'a2' });
  expect(nodeValues(pack, node('ep:e1'))).toMatchObject({ summary: 'g1', script: 'First line.\n\nSecond paragraph.', cond: 'a1' });
  expect(nodeValues(pack, node('cast:hero'))).toEqual({ summary: 'p', script: 's' });
  expect(nodeValues(pack, node('var:trust'))).toEqual({ range: '0~100' });
});

test('an episode node form shows and saves the choice line; clearing it drops the field', () => {
  const pack = storyPack();
  expect(nodeValues(pack, node('ep:e2'))).toMatchObject({ choice: '' });
  const saved = setNodeField(pack, node('ep:e2'), 'choice', 'Come inside.');
  expect(saved?.story?.episodes[1]?.choice).toBe('Come inside.');
  expect(saved && nodeValues(saved, node('ep:e2')).choice).toBe('Come inside.');
  const cleared = saved && setNodeField(saved, node('ep:e2'), 'choice', '');
  expect(cleared?.story?.episodes[1] && 'choice' in cleared.story.episodes[1]).toBe(false);
});

test('a node field saves into its place; a range keeps the start value inside it', () => {
  const pack = storyPack();
  expect(setNodeField(pack, node('ep:e2'), 'prompt', 'Rain at the door')?.story?.scenes?.[0]?.header).toBe('Rain at the door');
  expect(setNodeField(pack, node('ep:e2'), 'cond', 'trust >= 40')?.story?.episodes[1]?.advanceWhen).toBe('trust >= 40');
  expect(setNodeField(pack, node('ep:e2'), 'summary', '')).toBeNull();
  const ranged = setNodeField(pack, node('var:trust'), 'range', '40 ~ 80');
  expect(ranged?.story?.variables[0]).toMatchObject({ min: 40, max: 80, initial: 40 });
  expect(setNodeField(pack, node('var:trust'), 'range', '80~40')).toBeNull();
  expect(parseVarRange('a~b')).toBeUndefined();
});

test('an AI request on a node keeps only the changes to that node and undoes them back', () => {
  const pack = storyPack();
  const records = changeRecords([
    { path: 'episodes/e2/goal', before: 'Second goal', after: 'New goal' },
    { path: 'scenes/s2/header', before: 'h', after: 'Night' },
    { path: 'episodes/e1/goal', before: 'g1', after: 'Other' },
  ]);
  const mine = recordsUnder(records, nodePlaces(pack, node('ep:e2')));
  expect(mine.map(r => r.path)).toEqual(['episodes/e2/goal', 'scenes/s2/header']);
  const applied = applyRecords(pack, mine).pack;
  expect(applied.story?.episodes[1]?.goal).toBe('New goal');
  expect(applied.story?.episodes[0]?.goal).toBe('g1');
  expect(packEdits(pack, applied).map(e => e.section)).toEqual(['story']);
  expect(packEdits(pack, { ...pack, aboutText: '# About' })).toEqual([{ section: 'about', previous: '', value: '# About' }]);
  const undone = applyRecords(applied, mine.map(r => ({ ...r, applied: false }))).pack;
  expect(undone.story?.episodes[1]?.goal).toBe('Second goal');
  expect(undone.story?.scenes?.[0]?.header).toBe('h');
});

test('undo and reapply leave a place alone that was edited by hand after the chat change, and mark that record stale', () => {
  const pack = storyPack();
  const records = changeRecords([
    { path: 'episodes/e2/goal', before: 'Second goal', after: 'Chat goal' },
    { path: 'episodes/e1/goal', before: 'g1', after: 'Chat one' },
  ]);
  const applied = applyRecords(pack, records);
  expect(applied.records.every(r => r.applied && !r.stale)).toBe(true);
  // The writer edits episode 2's goal by hand after the chat changed it.
  const handEdited = setNodeField(applied.pack, node('ep:e2'), 'summary', 'Hand goal')!;
  const undo = applyRecords(handEdited, applied.records.map(r => ({ ...r, applied: false })));
  expect(undo.pack.story?.episodes[1]?.goal).toBe('Hand goal');
  expect(undo.pack.story?.episodes[0]?.goal).toBe('g1');
  expect(undo.records.map(r => [r.path, r.applied, r.stale ?? false])).toEqual([['episodes/e2/goal', true, true], ['episodes/e1/goal', false, false]]);
  // Reapply writes back only the record that was undone; the hand edit still stands.
  const redo = applyRecords(undo.pack, undo.records.map(r => ({ ...r, applied: true })));
  expect(redo.pack.story?.episodes[1]?.goal).toBe('Hand goal');
  expect(redo.pack.story?.episodes[0]?.goal).toBe('Chat one');
  expect(redo.records.map(r => r.stale ?? false)).toEqual([true, false]);
});

test('story nodes show the chosen picture and the line that moves them on', () => {
  setLocale('en');
  const pack = storyPack();
  const url = (p: string) => 'oc://' + p;
  expect(episodeVersions(pack, 'e2')).toEqual(['assets/s2.png']);
  expect(episodeVersions(pack, 'endA')).toEqual(['assets/stay.png']);
  const look = storyLook(pack, url, () => undefined);
  expect(look(node('ep:e2'))).toEqual({ image: 'oc://assets/s2.png', sub: expect.stringContaining('a2') });
  expect(look(node('ep:endA'))).toEqual({ image: 'oc://assets/stay.png', sub: 'trust >= 60' });
  expect(look(node('cast:hero'))).toEqual({ image: 'oc://assets/hero.png', sub: 'p' });
  expect(look(node('var:trust')).sub).toContain('100');
  const twoPictures = { ...pack, story: { ...pack.story!, episodes: pack.story!.episodes.map(e => e.id === 'e2' ? { ...e, cg: { image: 'assets/cg.png' } } : e) } };
  expect(storyLook(twoPictures, url, () => 0)(node('ep:e2')).image).toBe('oc://assets/s2.png');
  expect(storyLook(twoPictures, url, () => undefined)(node('ep:e2')).image).toBe('oc://assets/cg.png');
  expect(firstClause('Borrows a book. Then leaves.')).toBe('Borrows a book');
});

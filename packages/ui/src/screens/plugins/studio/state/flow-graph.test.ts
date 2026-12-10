import type { Pack } from '@opencharacter/core/studio';
import { expect, test } from 'vitest';
import { episodeNumbers, packToFlow } from './flow-graph.ts';

const manifest = { id: 'fixture', version: '1.0.0', name: 'fixture', kind: 'story' as const, creator: 'me', rating: 'all' as const, price: 0, license: 'CC-BY-4.0', recommendedProviders: [], tags: [] };
const hero = { id: 'hero', name: 'Hero', persona: 'p', speech: 's', greeting: 'hi', examples: [] };

function storyPack(): Pack {
  return {
    manifest, characters: [hero], lore: [],
    story: {
      variables: [{ id: 'trust', label: 'Trust', initial: 0, min: 0, max: 100 }],
      episodes: [
        { id: 'e1', title: 'One', goal: 'g1', advanceWhen: 'a1' },
        { id: 'e2', title: 'Two', goal: 'g2', advanceWhen: 'a2', sceneId: 's2' },
        { id: 'endA', title: 'Stay', goal: 'g', advanceWhen: 'trust >= 60', sceneId: 'sA' },
        { id: 'endB', title: 'Leave', goal: 'g', advanceWhen: 'trust < 60', sceneId: 'sB' },
      ],
      scenes: [
        { id: 's2', title: 'S2', header: 'h', cast: ['hero'], next: ['sA', 'sB'] },
        { id: 'sA', title: 'SA', header: 'h', cast: ['hero'] },
        { id: 'sB', title: 'SB', header: 'h', cast: ['hero'] },
      ],
    },
  };
}

test('story pack becomes cast, episode, variable and ending nodes', () => {
  const g = packToFlow(storyPack());
  expect(g.kind).toBe('story');
  expect(g.nodes.map(n => [n.id, n.kind])).toEqual([
    ['cast:hero', 'cast'], ['ep:e1', 'episode'], ['ep:e2', 'episode'],
    ['ep:endA', 'ending'], ['ep:endB', 'ending'], ['var:trust', 'variable'],
  ]);
});

test('episode numbers count the main line only; an ending has no number', () => {
  const numbers = episodeNumbers(storyPack().story!);
  expect([...numbers]).toEqual([['e1', 1], ['e2', 2]]);
  const episodes = packToFlow(storyPack()).nodes.filter(n => n.kind === 'episode');
  expect(episodes.map(n => n.ref.type === 'episode' ? numbers.get(n.ref.id) : undefined)).toEqual([1, 2]);
});

test('episodes chain in order and branch through scenes next', () => {
  const edges = packToFlow(storyPack()).edges.map(e => e.from + '>' + e.to + (e.dashed ? '~' : ''));
  expect(edges).toContain('ep:e1>ep:e2');
  expect(edges).toContain('ep:e2>ep:endA');
  expect(edges).toContain('ep:e2>ep:endB');
  expect(edges).not.toContain('ep:endA>ep:endB');
  expect(edges).toContain('cast:hero>ep:e1~');
});

test('a variable named in an ending condition links to that ending with a dashed edge', () => {
  const edges = packToFlow(storyPack()).edges.filter(e => e.from === 'var:trust');
  expect(edges.map(e => e.to)).toEqual(['ep:endA', 'ep:endB']);
  expect(edges.every(e => e.dashed)).toBe(true);
});

test('a story without scenes is a straight line with no endings', () => {
  const pack = storyPack();
  const story = { variables: [], episodes: pack.story?.episodes.slice(0, 2) ?? [] };
  const g = packToFlow({ ...pack, story });
  expect(g.nodes.filter(n => n.kind === 'ending')).toHaveLength(0);
  expect(g.edges.filter(e => !e.dashed)).toHaveLength(1);
});

test('character chat pack becomes cast, greeting, stage, variable, expression and lore nodes', () => {
  const pack: Pack = {
    manifest: { ...manifest, kind: 'character' },
    characters: [{ ...hero, arcs: [
      { id: 'a1', var: 'warmth', max: 30, text: 'polite' },
      { id: 'a2', var: 'warmth', min: 30, text: 'friendly' },
    ] }],
    lore: [{ id: 'l1', keys: ['k'], content: 'c' }],
  };
  const g = packToFlow(pack);
  expect(g.kind).toBe('chat');
  expect(g.nodes.map(n => n.kind)).toEqual(['cast', 'greeting', 'stage', 'stage', 'variable', 'expressions', 'lore']);
  const edges = g.edges.map(e => e.from + '>' + e.to);
  expect(edges).toContain('greet:hero>stage:a1');
  expect(edges).toContain('stage:a1>stage:a2');
  expect(edges).toContain('var:warmth>stage:a1');
});

test('each node carries the pack reference it edits', () => {
  const g = packToFlow(storyPack());
  expect(g.nodes.find(n => n.id === 'ep:e2')?.ref).toEqual({ type: 'episode', id: 'e2' });
  expect(g.nodes.find(n => n.id === 'cast:hero')?.ref).toEqual({ type: 'character', id: 'hero' });
});

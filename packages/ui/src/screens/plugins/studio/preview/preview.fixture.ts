import type { Pack } from '@opencharacter/core/studio';

// Test packs for the preview tab tests. Not imported by product code.
const manifest = { id: 'fixture', version: '1.0.0', name: 'fixture', kind: 'story' as const, creator: 'me', rating: 'all' as const, price: 0, license: 'CC-BY-4.0', recommendedProviders: [], tags: [] };
const hero = { id: 'hero', name: 'Hero', persona: 'p', speech: 's', greeting: 'Hello there', examples: [], portrait: 'assets/hero.png' };

export function storyPack(): Pack {
  return {
    manifest, characters: [hero], lore: [],
    story: {
      variables: [{ id: 'trust', label: 'Trust', initial: 30, min: 0, max: 100 }],
      episodes: [
        { id: 'e1', title: 'One', goal: 'g1', advanceWhen: 'a1', body: 'First line.\n\nSecond paragraph.' },
        { id: 'e2', title: 'Two', goal: 'Second goal', advanceWhen: 'a2', sceneId: 's2' },
        { id: 'endA', title: 'Stay', goal: 'Stay goal', advanceWhen: 'trust >= 60', sceneId: 'sA', cg: { image: 'assets/stay.png' } },
        { id: 'endB', title: 'Leave', goal: 'Leave goal', advanceWhen: 'trust < 60', sceneId: 'sB' },
      ],
      scenes: [
        { id: 's2', title: 'S2', header: 'h', cast: ['hero'], next: ['sA', 'sB'], background: 'assets/s2.png' },
        { id: 'sA', title: 'SA', header: 'h', cast: ['hero'] },
        { id: 'sB', title: 'SB', header: 'h', cast: ['hero'] },
      ],
    },
  };
}

export function chatPack(): Pack {
  return {
    manifest: { ...manifest, kind: 'character' as const },
    characters: [{ ...hero, expressions: { calm: 'assets/calm.png', smile: 'assets/smile.png', sad: 'assets/sad.png', angry: 'assets/angry.png', shy: 'assets/shy.png', surprise: 'assets/surprise.png' },
      arcs: [{ id: 'a1', var: 'close', max: 39, text: 'Stranger' }, { id: 'a2', var: 'close', min: 40, text: 'Friend' }] }],
    lore: [],
    story: {
      variables: [], episodes: [{ id: 'e1', title: 'One', goal: 'g', advanceWhen: 'a' }],
      relations: [{ id: 'close', label: 'Closeness', from: 'hero', to: 'user', initial: 20, min: 0, max: 100, maxStep: 10 }],
    },
  };
}


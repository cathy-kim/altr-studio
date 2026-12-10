import { describe, expect, test } from 'vitest';
import { loadPack } from './load.ts';
import { memPackFs, SEOHA_FILES } from '../testing.ts';

function without(key: string): Record<string, string> {
  const copy = { ...SEOHA_FILES };
  delete copy[key];
  return copy;
}

describe('loadPack', () => {
  test('loads characters, lore and story from a valid pack folder', async () => {
    const r = await loadPack(memPackFs(SEOHA_FILES), 'p');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pack.characters[0]?.name).toBe('서하');
    expect(r.pack.lore.length).toBe(2);
    expect(r.pack.story?.episodes.length).toBe(2);
  });
  test('a character id that is not a safe path segment is an issue', async () => {
    for (const id of ['..', '"a/b"', 'Seoha']) {
      const files = { ...SEOHA_FILES, 'p/character.yaml': SEOHA_FILES['p/character.yaml']?.replace('id: seoha', `id: ${id}`) ?? '' };
      const r = await loadPack(memPackFs(files), 'p');
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.issues.some((i) => i.file === 'character.yaml' && i.path === 'id')).toBe(true);
    }
  });
  test('reports a missing character.yaml by file name', async () => {
    const r = await loadPack(memPackFs(without('p/character.yaml')), 'p');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.some((i) => i.file === 'character.yaml')).toBe(true);
  });
  test('reports a missing required field by path', async () => {
    const files = { ...SEOHA_FILES, 'p/character.yaml': 'id: seoha\nname: 서하\npersona: a\nspeech: b\n' };
    const r = await loadPack(memPackFs(files), 'p');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.some((i) => i.file === 'character.yaml' && i.path.includes('greeting'))).toBe(true);
  });
  test('reports a YAML syntax error as an issue instead of throwing', async () => {
    const files = { ...SEOHA_FILES, 'p/character.yaml': 'name: [unclosed' };
    const r = await loadPack(memPackFs(files), 'p');
    expect(r.ok).toBe(false);
  });
  test('reports broken pack.json as an issue instead of throwing', async () => {
    const r = await loadPack(memPackFs({ ...SEOHA_FILES, 'p/pack.json': '{oops' }), 'p');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues[0]?.file).toBe('pack.json');
  });
  test('requires story/episodes.yaml when kind is story', async () => {
    const r = await loadPack(memPackFs(without('p/story/episodes.yaml')), 'p');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.some((i) => i.file === 'story/episodes.yaml')).toBe(true);
  });
  test('accepts a characters list in character.yaml', async () => {
    const files = {
      ...SEOHA_FILES,
      'p/character.yaml': 'characters:\n  - { id: a, name: 가, persona: p, speech: s, greeting: g }\n  - { id: b, name: 나, persona: p, speech: s, greeting: g }\n',
    };
    const r = await loadPack(memPackFs(files), 'p');
    expect(r.ok && r.pack.characters.map((c) => c.id)).toEqual(['a', 'b']);
  });
});

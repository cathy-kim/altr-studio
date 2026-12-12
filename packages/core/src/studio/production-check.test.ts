import { describe, expect, test } from 'vitest';
import type { Pack } from '@brnd-corp/altr-pack';
import { productionDefaults } from './production.ts';
import { isProductionSpec, productionGaps } from './production-check.ts';

const character = (id: string, alternates = 0, examples = 0) => ({
  id, name: id, persona: 'p', speech: 's', greeting: 'g',
  ...(alternates ? { alternateGreetings: Array.from({ length: alternates }, (_, i) => ({ text: 'alt ' + i })) } : {}),
  examples: Array.from({ length: examples }, () => ({ user: 'u', character: 'c' })),
});
const pack = (over: Partial<Pack>): Pack => ({ manifest: { id: 'w', name: 'w', kind: 'story' } as Pack['manifest'], characters: [], lore: [], ...over });
const episode = (id: string, sceneId?: string) => ({ id, title: id, goal: 'g', advanceWhen: 'a', ...(sceneId ? { sceneId } : {}) });

describe('카드와 결과 대조', () => {
  test('캐릭터챗: 인물·시작 세트·예시 수가 맞으면 빈 목록', () => {
    const spec = productionDefaults('character', 'romance');
    const made = pack({ characters: [character('a', 2, 4)] as Pack['characters'] });
    expect(productionGaps(spec, made)).toEqual([]);
  });
  test('캐릭터챗: 시작 세트·예시가 모자라면 카드 순서대로 알린다', () => {
    const spec = productionDefaults('character', 'romance');
    const made = pack({ characters: [character('a', 0, 1)] as Pack['characters'] });
    expect(productionGaps(spec, made)).toEqual([{ key: 'units', expected: 3, actual: 1 }, { key: 'examples', expected: 4, actual: 1 }]);
  });
  test('스토리챗: 인물·에피소드·장소를 센다', () => {
    const spec = productionDefaults('story', 'fantasy');
    const made = pack({
      characters: [character('a'), character('b')] as Pack['characters'],
      story: { variables: [], episodes: [episode('e1'), episode('e2'), episode('e3'), episode('e4')], places: [{ id: 'p', name: 'p', x: 0, y: 0 }] } as unknown as Pack['story'],
    });
    expect(productionGaps(spec, made)).toEqual([
      { key: 'characters', expected: 3, actual: 2 }, { key: 'units', expected: 3, actual: 4 }, { key: 'places', expected: 3, actual: 1 },
    ]);
  });
  test('비주얼 노벨: 갈림 장면이 가리키는 회차는 엔딩, 나머지는 챕터', () => {
    const spec = productionDefaults('vn', 'romance');
    const made = pack({
      characters: [character('a')] as Pack['characters'],
      story: {
        variables: [],
        episodes: [episode('c1', 's1'), episode('c2', 's2'), episode('c3', 's3'), episode('good', 'end-a'), episode('bad', 'end-b')],
        scenes: [{ id: 's3', next: ['end-a', 'end-b'] }],
      } as unknown as Pack['story'],
    });
    expect(productionGaps(spec, made)).toEqual([]);
  });
});

describe('저장된 값 확인', () => {
  test('카드 값은 통과, 깨진 값은 거른다', () => {
    expect(isProductionSpec(productionDefaults('vn', 'bl'))).toBe(true);
    expect(isProductionSpec(JSON.parse(JSON.stringify(productionDefaults('story', 'other'))))).toBe(true);
    expect(isProductionSpec(null)).toBe(false);
    expect(isProductionSpec({ format: 'world', imageSource: 'ai', counts: {} })).toBe(false);
    expect(isProductionSpec({ ...productionDefaults('character', 'other'), imageSource: 'mail' })).toBe(false);
    expect(isProductionSpec({ ...productionDefaults('character', 'other'), counts: { characters: 1 } })).toBe(false);
    expect(isProductionSpec({ ...productionDefaults('character', 'other'), tropes: 'obsession' })).toBe(false);
    expect(isProductionSpec({ ...productionDefaults('character', 'other'), speech: 'shout' })).toBe(false);
  });
});

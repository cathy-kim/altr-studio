import { describe, expect, test } from 'vitest';
import { evolutionUpdateIssues, lintPack } from './lint.ts';
import { CharacterSchema, EVOLUTION_LIMITS, EvolutionSchema, PackManifestSchema, type Pack } from '@brnd-corp/altr-pack';

const axes = [{ id: 'openness', label: '마음의 거리', low: '경계', high: '허물없음', initial: 10, min: 0, max: 100, maxStep: 6 }];
const stages = [
  { id: 'guest', title: '낯선 손님' },
  {
    id: 'regular', title: '단골',
    when: { all: [{ var: 'openness', min: 40 }, { var: 'affinity', min: 30 }], minTurns: 12 },
    outfit: { portrait: 'assets/seoha-regular.webp', expressions: { smile: 'assets/seoha-regular-smile.webp' } },
    text: '손님을 이름으로 부른다.',
    announce: '서하가 앞치마를 벗고 손님 맞을 채비를 했어요.',
    card: { image: 'assets/seoha-regular-card.webp', line: '기다리고 있었습니다.' },
    stickers: [{ id: 'regular-smile', image: 'assets/seoha-regular-smile-sticker.webp', meaning: '반가워서 살짝 웃는다' }],
  },
];

function character(evolution: unknown) {
  return CharacterSchema.parse({ id: 'seoha', name: '서하', persona: 'p', speech: 's', greeting: 'g', evolution });
}

describe('EvolutionSchema', () => {
  test('reads the spec example and keeps packs without evolution unchanged', () => {
    const parsed = character({ axes, stages });
    expect(parsed.evolution?.stages[1]?.card?.line).toBe('기다리고 있었습니다.');
    expect(parsed.evolution?.axes[0]?.maxStep).toBe(6);
    expect(CharacterSchema.parse({ id: 'seoha', name: '서하', persona: 'p', speech: 's', greeting: 'g' }).evolution).toBeUndefined();
  });

  test('axes default to none so a pack can evolve by flags or relations only', () => {
    expect(EvolutionSchema.parse({ stages: [{ id: 'guest', title: '손님' }] }).axes).toEqual([]);
  });

  test.each([
    ['a condition on the first stage', { axes, stages: [{ ...stages[0], when: { minTurns: 1 } }] }],
    ['duplicate stage ids', { axes, stages: [stages[0], { ...stages[1], id: 'guest' }] }],
    ['duplicate axis ids', { axes: [axes[0], axes[0]], stages }],
    ['more than four axes', { axes: ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => ({ ...axes[0], id })), stages }],
    ['an initial value outside the axis range', { axes: [{ ...axes[0], initial: 200 }], stages }],
    ['a zero maxStep', { axes: [{ ...axes[0], maxStep: 0 }], stages }],
    ['an announce line with a link', { axes, stages: [stages[0], { ...stages[1], announce: '여기로 https://example.com' }] }],
    ['an announce line with a line break', { axes, stages: [stages[0], { ...stages[1], announce: '한 줄\n두 줄' }] }],
    ['a card image outside assets/', { axes, stages: [stages[0], { ...stages[1], card: { image: '../x.png', line: '안녕' } }] }],
    ['a condition without min or max', { axes, stages: [stages[0], { ...stages[1], when: { all: [{ var: 'openness' }] } }] }],
    ['duplicate sticker ids', { axes, stages: [stages[0], { ...stages[1], id: 'r2' }, { ...stages[1], id: 'r3' }] }],
    ['no stages', { axes, stages: [] }],
  ])('rejects %s', (_name, evolution) => {
    expect(() => character(evolution)).toThrow();
  });
});

describe('lintPack evolution checks', () => {
  function pack(evolution: unknown, story?: Pack['story']): Pack {
    return {
      manifest: PackManifestSchema.parse({ id: 'seoha', version: '0.1.0', name: '책방', kind: story ? 'story' : 'character', creator: 'me', rating: 'all', price: 0, license: 'CC-BY-4.0' }),
      characters: [character(evolution)],
      lore: [],
      ...(story ? { story } : {}),
    };
  }
  const evolutionIssues = (p: Pack, assets: string[] = []) =>
    lintPack(p, assets.map((path) => ({ path, bytes: 10, format: 'webp' as const }))).filter((i) => i.path.includes('evolution'));

  test('a condition on an undeclared variable or flag is warned', () => {
    const issues = evolutionIssues(pack({ axes, stages: [stages[0], { id: 'regular', title: '단골', when: { all: [{ var: 'affinity', min: 30 }], flags: ['met'] } }] }));
    expect(issues.map((i) => i.path)).toEqual([
      'characters.0.evolution.stages.1.when.all.0.var',
      'characters.0.evolution.stages.1.when.flags.0',
    ]);
  });

  test('a story variable, a relation from this character and a declared flag are accepted', () => {
    const story: NonNullable<Pack['story']> = {
      variables: [{ id: 'affinity', label: '호감도', initial: 0, min: 0, max: 100 }],
      relations: [{ id: 'trust', label: '신뢰', from: 'seoha', to: 'user', initial: 0, min: 0, max: 100, maxStep: 5 }],
      flags: ['met'],
      episodes: [{ id: 'e1', title: 't', goal: 'g', advanceWhen: 'a' }],
    };
    const evolution = { axes, stages: [stages[0], { id: 'regular', title: '단골', when: { all: [{ var: 'affinity', min: 30 }, { var: 'trust', min: 10 }], flags: ['met'] } }] };
    expect(evolutionIssues(pack(evolution, story))).toEqual([]);
  });

  test('a condition outside the axis range can never be met', () => {
    const issues = evolutionIssues(pack({ axes, stages: [stages[0], { id: 'regular', title: '단골', when: { all: [{ var: 'openness', min: 140 }] } }] }));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toBe('characters.0.evolution.stages.1.when.all.0');
  });

  test('outfit, card and sticker images must be in the pack', () => {
    const evolution = { axes, stages: [stages[0], { ...stages[1], when: { all: [{ var: 'openness', min: 40 }] } }] };
    const missing = evolutionIssues(pack(evolution)).map((i) => i.path);
    expect(missing).toEqual([
      'characters.0.evolution.stages.1.outfit.portrait',
      'characters.0.evolution.stages.1.outfit.expressions.smile',
      'characters.0.evolution.stages.1.card.image',
      'characters.0.evolution.stages.1.stickers.0.image',
    ]);
    const all = ['assets/seoha-regular.webp', 'assets/seoha-regular-smile.webp', 'assets/seoha-regular-card.webp', 'assets/seoha-regular-smile-sticker.webp'];
    expect(evolutionIssues(pack(evolution), all)).toEqual([]);
  });
});

describe('evolution limits', () => {
  const many = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
  test('stage count, sticker count, condition count and stage text length are capped in one place', () => {
    const stage = (i: number) => ({ id: 's' + i, title: 't' + i, ...(i === 0 ? {} : { when: { minTurns: i } }) });
    expect(EvolutionSchema.safeParse({ stages: many(EVOLUTION_LIMITS.stages, stage) }).success).toBe(true);
    expect(EvolutionSchema.safeParse({ stages: many(EVOLUTION_LIMITS.stages + 1, stage) }).success).toBe(false);
    const sticker = (i: number) => ({ id: 'k' + i, image: 'assets/k.webp', meaning: 'm' });
    expect(EvolutionSchema.safeParse({ stages: [{ id: 'a', title: 'a', stickers: many(EVOLUTION_LIMITS.stickers + 1, sticker) }] }).success).toBe(false);
    const cond = { var: 'openness', min: 1 };
    expect(EvolutionSchema.safeParse({ axes, stages: [{ id: 'a', title: 'a' }, { id: 'b', title: 'b', when: { all: many(EVOLUTION_LIMITS.conditions + 1, () => cond) } }] }).success).toBe(false);
    expect(EvolutionSchema.safeParse({ stages: [{ id: 'a', title: 'a', text: 'x'.repeat(EVOLUTION_LIMITS.stageText + 1) }] }).success).toBe(false);
  });

  test('numbers must be finite', () => {
    expect(EvolutionSchema.safeParse({ axes: [{ ...axes[0], max: Infinity }], stages }).success).toBe(false);
    expect(EvolutionSchema.safeParse({ axes, stages: [stages[0], { ...stages[1], when: { all: [{ var: 'openness', min: Number.NaN }] } }] }).success).toBe(false);
  });
});

describe('evolutionUpdateIssues', () => {
  const pack = (ids: string[]): Pack => ({ characters: [character({ stages: ids.map((id) => ({ id, title: id, ...(id === ids[0] ? {} : { when: { minTurns: 1 } }) })) })] } as unknown as Pack);
  test('warns when a published stage id is removed and stays quiet when stages are only added', () => {
    expect(evolutionUpdateIssues(pack(['guest', 'regular']), pack(['guest', 'regular', 'friend']))).toEqual([]);
    const issues = evolutionUpdateIssues(pack(['guest', 'regular']), pack(['guest', 'friend']));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('regular');
  });
});

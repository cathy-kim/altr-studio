/// <reference types="node" />
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { storyPackToWorld, type StoryPackInput } from './convert.ts';
import { WORLD_MAX_BYTES } from './limits.ts';
import { byteLength, hasUrl } from './normalize.ts';
import { validateWorld } from './validate.ts';

const load = (name: string): StoryPackInput => JSON.parse(readFileSync(join(import.meta.dirname, 'convert-fixtures', name), 'utf8')) as StoryPackInput;
const branching = load('branching-pack.json');
const minimal = load('minimal-pack.json');
const clone = (pack: StoryPackInput): StoryPackInput => structuredClone(pack);
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
};

describe('storyPackToWorld: 갈림길 있는 팩', () => {
  const result = storyPackToWorld(clone(branching));
  const { world, report } = result;

  test('결과가 validate 를 통과하고 32KB 이하이며 주소가 없다', () => {
    expect(result.validation.ok).toBe(true);
    expect(validateWorld(world).ok).toBe(true);
    expect(byteLength(JSON.stringify(world))).toBeLessThanOrEqual(WORLD_MAX_BYTES);
    expect(strings(world).filter(hasUrl)).toEqual([]);
  });

  test('인물 id 를 세계 id 형식으로 바꾸고 나이는 성인 기본값으로 채워 보고한다', () => {
    expect(world.npcs.map(n => n.id)).toEqual(['seo_ha', 'do_jin']);
    expect(world.npcs.every(n => n.age >= 18)).toBe(true);
    expect(report.filled.filter(f => f.path.endsWith('.age')).map(f => f.path)).toEqual(['npcs[0].age', 'npcs[1].age']);
  });

  test('인사말의 그림 표식·구분선을 빼고 persona 의 주소를 지운다', () => {
    expect(world.npcs[0]!.greeting).toBe('빗소리가 처마를 두드린다.\n\n"어서 오십시오. 비가 그칠 때까지 머무르셔도 됩니다."');
    expect(world.npcs[0]!.persona).not.toContain('example.org');
    expect(report.dropped.map(d => d.path)).toContain('npcs[0].persona');
  });

  test('갈림 장면 뒤 회차는 세계 엔딩으로, 나머지는 선행 조건 사슬로 옮긴다', () => {
    expect(world.episodes.map(e => e.id)).toEqual(['rain', 'secret']);
    expect(world.episodes[0]!.opening).toBe('비가 갑자기 쏟아진다. 당신은 등불 하나 걸린 책방 처마 밑으로 뛰어든다.');
    expect(world.episodes[1]!.requires).toEqual({ all: [{ ep: 'rain' }] });
    expect(world.episodes[1]!.cast).toEqual(['seo_ha', 'do_jin']);
    expect(world.endings?.map(e => [e.id, e.name, e.t, e.when])).toEqual([
      ['stay', '책방에 남다', '남아서 비밀을 지킨다', { all: [{ ep: 'secret' }] }],
      ['leave', '골목을 떠나다', '책을 두고 떠난다', { all: [{ ep: 'secret' }] }],
    ]);
    expect(report.moved.map(m => m.path)).toEqual(expect.arrayContaining(['episodes[1].requires', 'endings[0]', 'endings[1]']));
  });

  test('변수는 주인공 상태로, 사용자 관계는 인물 상태로 옮기고 인물끼리 관계는 버린다', () => {
    expect(world.states).toEqual([
      { id: 'suspicion', name: '의심', target: 'player', kind: 'number', min: 0, max: 100, init: 10 },
      { id: 'coin', name: '엽전', target: 'player', kind: 'number', min: 0, max: 50, init: 3 },
      { id: 'trust', name: '신뢰', target: 'npc', kind: 'number', min: 0, max: 100, init: 0 },
    ]);
    expect(report.filled.map(f => f.path)).toContain('states[1].init');
    expect(report.dropped.map(d => d.source)).toContain('story.relations[2]');
  });

  test('아이템을 옮기고 그림·효과 칸은 버렸다고 보고한다', () => {
    expect(world.items?.map(i => [i.id, i.name, i.t])).toEqual([['nameless_book', '표지 없는 책', '금서로 의심받는 낡은 책'], ['umbrella', '기름종이 우산', '']]);
    expect(report.dropped.map(d => d.source)).toEqual(expect.arrayContaining(['story.items[0].effect', 'story.items[0].image']));
  });

  test('등급 15 는 teen, 로어는 항목을 이어 붙인다', () => {
    expect(world.tier).toBe('teen');
    expect(world.lore).toContain('한양');
    expect(world.lore).toContain('금서');
  });
});

describe('storyPackToWorld: 쓰지 않은 칸은 모두 보고한다', () => {
  // 리뷰 재현: 쓰이지 않거나 다른 칸에 가려진 글이 보고 없이 사라지면 안 된다.
  const pack = clone(branching);
  pack.story!.episodes[0]!.body = '책장 사이로 빗물이 스민다.';
  pack.story!.episodes[0]!.choice = '처마 밑으로 들어간다';
  pack.story!.episodes[0]!.cg = { image: 'assets/rain.webp' };
  pack.story!.episodes[2]!.hook = '등불이 흔들린다.';
  pack.story!.flags = ['met_seoha'];
  pack.story!.timeline = [{ id: 't1', date: '1790', title: '책방 문을 열다' }];
  pack.story!.bonds = [{ a: 'seo-ha', b: 'do-jin', label: '옛 이웃' }];
  pack.story!.factions = [{ id: 'guild', name: '책쾌 조합' }];
  pack.story!.places = [{ id: 'shop', name: '책방', x: 10, y: 10 }];
  Object.assign(pack.characters[0]!, { anchors: ['비 오는 날'], arcs: [{ id: 'a1', var: 'trust', min: 10, text: '마음을 연다' }], tags: ['과묵'], portrait: 'assets/seoha.webp', evolution: { stages: [] } });
  pack.lore![0]!.extensions = { order: 1 };
  pack.characters[1]!.name = 'do\u0007jin';
  const { report, validation } = storyPackToWorld(pack);
  const sources = (list: readonly { source: string }[]): string[] => list.map(x => x.source);

  test('결과는 여전히 검사를 통과한다', () => {
    expect(validation.ok).toBe(true);
  });

  test('첫 회차 body 는 story.opening 뒤에 이어 붙여 살린다', () => {
    expect(validation.ok && validation.world.episodes[0]!.opening).toContain('책장 사이로 빗물이 스민다.');
  });

  test('쓰지 않은 회차·엔딩 칸을 보고한다', () => {
    expect(sources(report.dropped)).toEqual(expect.arrayContaining([
      'story.episodes[0].choice', 'story.episodes[0].cg',
      'story.episodes[2].advanceWhen', 'story.episodes[2].goal', 'story.episodes[2].hook',
      'story.episodes[3].advanceWhen', 'story.episodes[3].goal',
    ]));
  });

  test('세계 형식에 자리가 없는 story·인물·장면·로어 칸을 보고한다', () => {
    expect(sources(report.dropped)).toEqual(expect.arrayContaining([
      'story.flags', 'story.timeline', 'story.bonds', 'story.factions', 'story.places',
      'characters[0].anchors', 'characters[0].arcs', 'characters[0].tags', 'characters[0].portrait', 'characters[0].evolution',
      'story.scenes[0].title', 'story.scenes[0].header', 'lore[0].extensions', 'story.relations[0].maxStep',
    ]));
  });

  test('정리한 글과 추정한 값을 보고한다', () => {
    expect(sources(report.dropped)).toEqual(expect.arrayContaining(['characters[0].greeting', 'characters[1].name']));
    expect(report.filled.map(f => f.path)).toEqual(expect.arrayContaining(['tier']));
  });
});

describe('storyPackToWorld: 상한과 크기', () => {
  test('최소 팩도 통과하고 19 등급은 adult 로 옮긴다', () => {
    const r = storyPackToWorld(clone(minimal));
    expect(r.validation.ok).toBe(true);
    expect(r.world.tier).toBe('adult');
    expect(r.world.lang).toBe('en');
    expect(r.world.npcs[0]!.age).toBeGreaterThanOrEqual(19);
  });

  test('긴 칸은 자르고 넘친 인물·회차는 버린 칸으로 보고한다', () => {
    const pack = clone(branching);
    pack.manifest.name = '가'.repeat(60);
    pack.characters = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `인물${i}`, persona: '나'.repeat(2000), speech: '', greeting: '' }));
    pack.story!.scenes = [];
    pack.story!.episodes = Array.from({ length: 10 }, (_, i) => ({ id: `ep-${i}`, title: `회차${i}`, goal: '다'.repeat(1600), advanceWhen: '라' }));
    const r = storyPackToWorld(pack);
    expect(r.validation.ok).toBe(true);
    expect(byteLength(JSON.stringify(r.world))).toBeLessThanOrEqual(WORLD_MAX_BYTES);
    expect(r.world.name.length).toBe(40);
    expect(r.world.npcs).toHaveLength(6);
    expect(r.world.episodes).toHaveLength(8);
    expect(r.report.truncated.map(t => t.path)).toEqual(expect.arrayContaining(['name', 'npcs[0].persona']));
    expect(r.report.dropped.map(d => d.source)).toEqual(expect.arrayContaining(['characters[6]', 'characters[7]', 'story.episodes[8]', 'story.episodes[9]']));
  });

  test('32KB 를 넘으면 큰 칸부터 줄여 맞추고 보고한다', () => {
    const pack = clone(branching);
    pack.lore = [{ id: 'big', keys: ['큰'], content: '마'.repeat(5000) }];
    pack.characters = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `인물${i}`, persona: '바'.repeat(1500), speech: '사'.repeat(400), greeting: '아'.repeat(300) }));
    const r = storyPackToWorld(pack);
    expect(r.validation.ok).toBe(true);
    expect(byteLength(JSON.stringify(r.world))).toBeLessThanOrEqual(WORLD_MAX_BYTES);
    const fitted = r.report.truncated.filter(t => t.reason.includes('32KB'));
    expect(fitted.length).toBeGreaterThan(0);
    // 같은 칸을 여러 번 줄여도 한 줄로 합친다.
    expect(new Set(fitted.map(t => t.path)).size).toBe(fitted.length);
  });

  test('엔딩이 하나뿐이면 세계 엔딩 대신 이어지는 회차로 둔다', () => {
    const pack = clone(branching);
    pack.story!.scenes = pack.story!.scenes!.map(s => s.id === 'inside' ? { ...s, next: ['stay-end'] } : s);
    const r = storyPackToWorld(pack);
    expect(r.validation.ok).toBe(true);
    expect(r.world.endings).toBeUndefined();
  });

  test('겹치는 id 는 뒤에 번호를 붙여 피한다', () => {
    const pack = clone(branching);
    pack.characters[1]!.id = 'seo_ha';
    const r = storyPackToWorld(pack);
    expect(r.world.npcs.map(n => n.id)).toEqual(['seo_ha', 'seo_ha_2']);
    expect(r.validation.ok).toBe(true);
  });
});

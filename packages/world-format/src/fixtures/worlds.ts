/**
 * 고정 예제용 세계 빌더. 부를 때마다 새 객체를 돌려준다(예제끼리 서로 바꾸지 않게).
 * 정상 세계 셋: 기본(baseWorld)·흐름(flowWorld)·플레이어(playWorld). 이름·인물·사건은 이 시험을 위해 새로 지었다.
 */
import type { World, WorldEpisode, WorldNpc } from '../types.ts';

export const npc = (id: string, name: string, extra: Partial<WorldNpc> = {}): WorldNpc => ({
  id, name, age: 30, persona: `${name}. 운종가 뒷골목에서 오래 살아온 사람이다. 말보다 손이 먼저 움직인다.`, speech: '짧은 존댓말.', ...extra,
});

export const episode = (id: string, cast: string[], extra: Partial<WorldEpisode> = {}): WorldEpisode => ({
  id, name: `장면 ${id}`, cast, premise: '손님이 비를 피해 책방에 들어선다.', opening: '빗소리가 처마를 두드린다. 문을 밀자 오래된 종이 냄새가 밀려온다.', ...extra,
});

export function baseWorld(): World {
  return {
    format: 'segye.world/1',
    name: '비 오는 책방',
    tagline: '',
    lang: 'ko',
    lore: '',
    npcs: [npc('seoha', '서하'), npc('dojin', '도진')],
    episodes: [episode('rain', ['seoha'])],
  };
}

/** 기본 칸을 거의 다 채운 세계. */
export function fullBaseWorld(): World {
  const w = baseWorld();
  w.tagline = '비가 그칠 때까지 머무는 책방';
  w.lore = '조선 후기 한양. 운종가 뒷골목에 등불 하나 걸린 책방이 있다. 비가 오면 손님이 늘어난다.';
  w.base = 'deungbul';
  w.tier = 'teen';
  w.npcs[0] = npc('seoha', '서하', {
    role: '책방 주인', greeting: '어서 오십시오. 비가 그칠 때까지 머무르셔도 됩니다.',
    suggest: ['책을 추천해 달라고 한다', '비 이야기를 꺼낸다', '조용히 앉는다'],
    goal: { t: '단골이 된다', at: 60 }, leave: { temper: 'high', hurt: ['가난', '아버지'], block: 60 },
  });
  w.episodes = [
    episode('rain', ['seoha', 'dojin'], {
      kind: '에피소드', beats: '손님이 들어온다 → 서하가 책을 꺼낸다 → 비가 그친다.',
      goal: { t: '책 한 권을 빌린다', steps: ['책장을 둘러본다', '서하에게 묻는다'], turns: 12 },
    }),
  ];
  w.acts = [
    { kind: 'kiss', label: '입맞춤', desc: '살짝 입을 맞춘다' },
    { kind: 'hug', label: '안기', desc: '조심스럽게 안는다' },
    { kind: 'hand', label: '손잡기', desc: '손을 잡는다' },
    { kind: 'slap', label: '뺨', desc: '뺨을 친다' },
    { kind: 'push', label: '밀치기', desc: '어깨를 민다' },
  ];
  w.sky = { time: 'compressed', dayMinutes: 24, at: '18:40', season: 'fixed', seasonAt: 'summer', seasonTurns: 30, weather: 'rain' };
  return w;
}

/** 흐름 칸(결말·선행 조건·상태·세계 엔딩·방향·아이템·관계 단계·기억·그래프·키)을 다 쓰는 세계. */
export function flowWorld(): World {
  const w = baseWorld();
  w.states = [
    { id: 'trust', name: '신뢰', target: 'npc', kind: 'number', min: 0, max: 100, init: 0, rule: '도와주면 오른다', show: true },
    { id: 'mood', name: '기분', target: 'player', kind: 'enum', values: ['맑음', '흐림'], init: '맑음', main: true },
    { id: 'note', name: '메모', target: 'player', kind: 'text', init: '' },
  ];
  w.episodes = [
    episode('rain', ['seoha'], {
      main: true,
      endings: [
        { id: 'stay', name: '머문다', t: '비가 그칠 때까지 머문다', effects: [{ state: 'trust', npc: 'seoha', add: 5 }, { state: 'mood', set: '흐림' }] },
        { id: 'go_out', name: '떠난다', t: '' },
      ],
    }),
    episode('again', ['seoha', 'dojin'], {
      requires: {
        all: [{ ep: 'rain', ends: ['stay'] }],
        state: [{ id: 'trust', npc: 'seoha', op: 'gte', value: 5 }],
        item: ['umbrella'],
      },
    }),
  ];
  w.npcs[1] = npc('dojin', '도진', {
    requires: { all: [{ ep: 'rain' }] },
    arc: [{ ending: 'together', t: '끝까지 곁에 남는다' }],
    stages: [
      { state: 'trust', at: 10, name: '아는 사이', speech: '조심스러운 존댓말.' },
      { state: 'trust', at: 50, name: '벗', speech: '편한 반말.' },
    ],
    memories: [{ id: 'first_rain', t: '처음 비 오던 날 우산을 빌려준 일', when: { all: [{ ep: 'rain' }] } }],
  });
  w.endings = [
    { id: 'together', name: '함께', t: '책방에 남는다', when: { all: [{ ep: 'again' }] }, scene: '비가 그치고 등불이 켜진다.' },
    { id: 'alone', name: '홀로', t: '', when: { state: [{ id: 'mood', op: 'eq', value: '흐림' }] }, scene: '' },
  ];
  w.direction = { target: 'together', strength: 'soft', pace: 10 };
  w.items = [
    {
      id: 'umbrella', name: '우산', t: '낡은 기름종이 우산', rarity: 2, icon: 'umbrella',
      sources: [{ kind: 'start' }, { kind: 'episode', ep: 'rain' }, { kind: 'ending', ep: 'rain', ending: 'stay' }, { kind: 'gift', npc: 'seoha' }],
      uses: [{ kind: 'like', npc: 'seoha', n: 2 }, { kind: 'clue', npc: 'dojin', t: '비 오는 날의 기억' }, { kind: 'key', ep: 'again' }, { kind: 'state', state: 'trust', npc: 'seoha', add: 3 }],
    },
    { id: 'old_book', name: '헌책', t: '', sources: [{ kind: 'gift', npc: 'dojin' }], uses: [{ kind: 'ending', ending: 'alone' }, { kind: 'key', npc: 'dojin' }] },
  ];
  w.flow = {
    strict: false,
    pos: { start: [0, 0], 'ep:rain': [120, 0], 'end:rain:stay': [240, -40], 'wend:together': [360, 0] },
    keys: { ep: { rain: 'e0', again: 'e1' }, npc: { seoha: 'n0', dojin: 'n1' } },
  };
  return w;
}

/** 플레이어 칸(역할·시작/선택·페르소나·양식 카드)을 다 쓰는 세계. */
export function playWorld(): World {
  const w = baseWorld();
  w.roles = [{ id: 'guest', name: '손님', persona: '비를 피해 들어온 나그네. 이름을 잘 밝히지 않는다.', speech: '느린 말투.', intro: '젖은 소매를 턴다.' }];
  w.play = { start: 'guest', pick: ['guest', 'seoha'] };
  w.persona = [
    { id: 'nick', label: '호칭', kind: 'text', visibility: 'all', ask: '뭐라고 부를까요?', required: true },
    { id: 'job', label: '직업', kind: 'enum', values: ['선비', '상인'], visibility: 'npcs', npcs: ['seoha'] },
  ];
  w.episodes[0]!.ask = ['nick'];
  return w;
}

/** 키 고정 시험용: 흐름 키 표만 있는 세계. */
export function keyedWorld(): World {
  const w = baseWorld();
  w.episodes.push(episode('fog', ['dojin']));
  w.flow = { keys: { ep: { rain: 'e0', fog: 'e1' }, npc: { seoha: 'n0', dojin: 'n1' } } };
  return w;
}

/** w 를 fn 으로 고쳐 돌려준다. 잘못된 값을 넣을 때는 Loose 로 본다. */
export function edit<T>(w: T, fn: (w: T) => void): T {
  fn(w);
  return w;
}

/** 타입을 벗어난 값을 넣을 때 쓰는 느슨한 보기. */
export const loose = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;

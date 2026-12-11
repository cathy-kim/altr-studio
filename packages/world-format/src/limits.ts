/**
 * segye.world/1 세계 문서의 값 범위와 허용 목록.
 * 수치는 ALTR World 서버가 받는 범위와 같아야 한다(parity.test.ts 가 대조한다).
 * 이 파일은 상수만 둔다. 판정은 validate*.ts 가 한다.
 */

export const WORLD_FORMAT = 'segye.world/1';
/** 직렬화한 JSON 의 UTF-8 바이트 상한. */
export const WORLD_MAX_BYTES = 32_768;
/** 한 번 검사에서 돌려주는 오류 수 상한. */
export const MAX_ERRORS = 30;

export const WORLD_LANGS = ['ko', 'en', 'ja'] as const;
export const WORLD_BASES = ['deungbul', 'seoripo', 'neon'] as const;
export const EPISODE_KINDS = ['에피소드', '던전'] as const;
export const ACT_KINDS = ['kiss', 'hug', 'hand', 'slap', 'push'] as const;
export const TEMPERS = ['high', 'normal', 'low'] as const;

export const SKY_TIMES = ['realtime', 'compressed', 'fixed'] as const;
export const SKY_SEASON_RULES = ['progress', 'realtime', 'fixed'] as const;
export const SKY_SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export const SKY_WEATHERS = ['auto', 'clear', 'cloudy', 'rain', 'off'] as const;

/** 이용 등급. 낮은 것부터. 등급이 없는 세계는 teen 과 같이 본다. */
export const WORLD_TIERS = ['teen', 'general', 'adult'] as const;
/** general·adult 세계의 인물 최소 나이. */
export const TIER_ADULT_AGE = 19;

export const STATE_KINDS = ['number', 'enum', 'text'] as const;
export const STATE_TARGETS = ['player', 'npc'] as const;
export const REQ_OPS = ['eq', 'ne', 'gte', 'lte'] as const;
export const DIRECTION_STRENGTHS = ['soft', 'mid', 'strong'] as const;
export const PERSONA_KINDS = ['text', 'enum'] as const;
export const PERSONA_VISIBILITY = ['all', 'npcs', 'none'] as const;

/** 아이템을 얻는 곳: 종류마다 받는 칸. */
export const ITEM_SOURCE_FIELDS = { start: [], episode: ['ep'], ending: ['ep', 'ending'], gift: ['npc'] } as const;
/** 아이템 쓰임: 종류마다 받는 칸. */
export const ITEM_USE_FIELDS = {
  like: ['npc', 'n'], clue: ['npc', 't'], key: ['ep', 'npc'], ending: ['ending'], state: ['state', 'npc', 'add'],
} as const;

export const WORLD_LIMITS = {
  name: 40, tagline: 120, lore: 4000,
  npcs: {
    min: 1, max: 6, name: 30, persona: 1500, speech: 400, ageMin: 18, ageMax: 120,
    role: 30, greeting: 300, suggest: 80, suggestMax: 3, goal: 40, goalAtMin: 20, goalAtMax: 100,
    leave: { hurtMax: 8, hurt: 20, blockMin: 30, blockMax: 1440 },
  },
  acts: { min: 0, max: 5, label: 12, desc: 60 },
  episodes: {
    min: 0, max: 8, name: 40, premise: 1500, opening: 1500, beats: 1500,
    goal: 60, turnsMin: 5, turnsMax: 30, step: 40, stepsMin: 2, stepsMax: 4,
  },
  sky: { at: 5, dayMinutes: [10, 1440], seasonTurns: [5, 500] },
} as const;

/** 흐름 칸(결말·선행 조건·상태·세계 엔딩·방향·아이템·관계 단계·기억·그래프) 상한. */
export const FLOW_LIMITS = {
  endings: { max: 4, name: 30, t: 80, effects: 4 },
  requires: { all: 8, state: 4, item: 4, text: 40 },
  states: { player: 5, npc: 3, name: 20, rule: 200, valuesMin: 2, valuesMax: 6, value: 20, range: 1000, defaultMin: 0, defaultMax: 100 },
  worldEndings: { min: 2, max: 4, name: 30, t: 80, scene: 1500 },
  direction: { paceMin: 3, paceMax: 30 },
  items: { max: 12, name: 20, t: 80, rarityMin: 1, rarityMax: 3, sources: 4, uses: 4, like: 3 },
  arc: { max: 4, t: 80 },
  stages: { max: 3, name: 20, speech: 400 },
  memories: { max: 6, t: 120 },
  flow: { pos: 64, coord: 10_000, keys: 64 },
} as const;

/** 플레이어 칸(제작자 역할·시작/선택·페르소나) 상한. */
export const PLAY_LIMITS = {
  roles: { max: 4, name: 30, persona: 1500, speech: 400, intro: 300 },
  persona: { max: 6, label: 20, ask: 120, valuesMin: 2, valuesMax: 6, value: 20 },
} as const;

/** 세계 안 id(인물·에피소드·상태 등). */
export const ID_PATTERN = /^[a-z][a-z0-9_]{1,23}$/;
/** 아이템 아이콘(스프라이트 키). */
export const ICON_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;
/** 편집 그래프의 노드 이름. 소문자 머리말(start·ep·end·wend·item·npc) 뒤에 ':' 로 이은 id 가 0~2개 온다. */
export const POS_KEY_PATTERN = /^[a-z]{2,5}(:[a-z][a-z0-9_]{1,23}){0,2}$/;
/** 엔진 키: 에피소드 'e'+번호, 인물 'n'+번호. */
export const ENGINE_KEY_PATTERN = { ep: /^e\d{1,3}$/, npc: /^n\d{1,3}$/ } as const;
/** 플레이어 역할 id 로 쓸 수 없는 엔진 키 꼴. */
export const ENGINE_KEY_LIKE = /^[ne]\d+$/;
/** 상태 태그를 깨는 글자. */
export const TAG_BREAKERS = /[:[\]]/;
/** 하늘 시각 'HH:MM'. */
export const SKY_AT_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** 세계 엔딩 id 로 쓸 수 없는 값(방향 target 의 예약어). */
export const NEAREST = 'nearest';

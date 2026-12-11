/**
 * segye.world/1 세계 문서 타입. validateWorld 가 돌려주는 정규화된 모양이다.
 * 선택 칸은 정규화 뒤에도 없을 수 있다(그때는 키가 없다).
 */
import type {
  ACT_KINDS, DIRECTION_STRENGTHS, EPISODE_KINDS, PERSONA_KINDS, PERSONA_VISIBILITY, REQ_OPS, SKY_SEASON_RULES, SKY_SEASONS,
  SKY_TIMES, SKY_WEATHERS, STATE_KINDS, STATE_TARGETS, TEMPERS, WORLD_BASES, WORLD_LANGS, WORLD_TIERS,
} from './limits.ts';

export type WorldLang = (typeof WORLD_LANGS)[number];
export type WorldTier = (typeof WORLD_TIERS)[number];
export type ActKind = (typeof ACT_KINDS)[number];
export type StateKind = (typeof STATE_KINDS)[number];
export type StateTarget = (typeof STATE_TARGETS)[number];
export type ReqOp = (typeof REQ_OPS)[number];

/** 검사 오류 하나. path 는 'npcs[0].age' 같은 칸 경로, 문서 전체면 ''. */
export interface WorldError {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

/** 선행 조건(잠금·도달 조건). */
export interface WorldRequires {
  all?: { ep: string; ends?: string[] }[];
  state?: { id: string; npc?: string; op?: ReqOp; value: unknown }[];
  item?: string[];
}

export interface WorldStateEffect { state: string; npc?: string; add?: number; set?: unknown }

export interface WorldNpc {
  id: string;
  name: string;
  age: number;
  persona: string;
  speech: string;
  role?: string;
  greeting?: string;
  suggest?: string[];
  goal?: { t: string; at: number };
  leave?: { temper?: (typeof TEMPERS)[number]; hurt?: string[]; block?: number };
  requires?: WorldRequires;
  arc?: { ending: string; t: string }[];
  stages?: { state: string; at: number; name: string; speech: string }[];
  memories?: { id: string; t: string; when?: WorldRequires }[];
}

export interface WorldEpisode {
  id: string;
  name: string;
  cast: string[];
  premise: string;
  opening: string;
  kind?: (typeof EPISODE_KINDS)[number];
  beats?: string;
  goal?: { t: string; steps?: string[]; turns: number };
  endings?: { id: string; name: string; t: string; effects?: WorldStateEffect[] }[];
  requires?: WorldRequires;
  main?: boolean;
  ask?: string[];
}

export interface WorldAct { kind: ActKind; label: string; desc: string }

export interface WorldSky {
  time?: (typeof SKY_TIMES)[number];
  dayMinutes?: number;
  at?: string;
  season?: (typeof SKY_SEASON_RULES)[number];
  seasonAt?: (typeof SKY_SEASONS)[number];
  seasonTurns?: number;
  weather?: (typeof SKY_WEATHERS)[number];
}

export interface WorldState {
  id: string;
  name: string;
  target: StateTarget;
  kind: StateKind;
  values?: string[];
  min?: number;
  max?: number;
  init: unknown;
  rule?: string;
  main?: boolean;
  show?: boolean;
}

export interface WorldEnding { id: string; name: string; t: string; when: WorldRequires; scene: string }

export interface WorldDirection { target?: string; strength?: (typeof DIRECTION_STRENGTHS)[number]; pace?: number }

export interface WorldItemRef { kind: string; ep?: string; npc?: string; ending?: string; state?: string; t?: string; n?: number; add?: number }

export interface WorldItem {
  id: string;
  name: string;
  t: string;
  rarity?: number;
  icon?: string;
  sources: WorldItemRef[];
  uses: WorldItemRef[];
}

export interface WorldFlow {
  strict?: boolean;
  pos?: Record<string, [number, number]>;
  keys?: { ep?: Record<string, string>; npc?: Record<string, string> };
}

export interface WorldRole { id: string; name: string; persona: string; speech?: string; intro?: string }

export interface WorldPlay { start?: string; pick?: string[] }

export interface WorldPersona {
  id: string;
  label: string;
  kind: (typeof PERSONA_KINDS)[number];
  values?: string[];
  visibility: (typeof PERSONA_VISIBILITY)[number];
  npcs?: string[];
  ask?: string;
  required?: boolean;
}

export interface World {
  format: 'segye.world/1';
  name: string;
  tagline: string;
  lang: WorldLang;
  lore: string;
  npcs: WorldNpc[];
  episodes: WorldEpisode[];
  base?: (typeof WORLD_BASES)[number];
  acts?: WorldAct[];
  sky?: WorldSky;
  tier?: WorldTier;
  states?: WorldState[];
  endings?: WorldEnding[];
  direction?: WorldDirection;
  items?: WorldItem[];
  flow?: WorldFlow;
  roles?: WorldRole[];
  play?: WorldPlay;
  persona?: WorldPersona[];
}

export interface ValidateOptions {
  /** 지난번에 저장한 문서. 주면 그 문서의 엔진 키 표(flow.keys)가 새 문서에도 그대로 있어야 통과한다. */
  readonly prev?: unknown;
}

export type ValidateResult =
  | { readonly ok: true; readonly world: World; readonly bytes: number }
  | { readonly ok: false; readonly errors: WorldError[] };

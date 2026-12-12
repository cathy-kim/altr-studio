/**
 * Studio 세계 게임(segye.world/1) 편집 상태. 문서를 고칠 때마다 @brnd-corp/altr-world-format 의 validateWorld 로 다시 검사하고,
 * 등급(teen·general·adult)을 고르기 전에는 문서가 맞아도 내보내기를 막는다.
 * 검사 규칙은 형식 패키지가 정본이다. 여기서는 복사하지 않고 부르기만 한다.
 */
import {
  ACT_KINDS, DIRECTION_STRENGTHS, EPISODE_KINDS, ITEM_SOURCE_FIELDS, ITEM_USE_FIELDS, PERSONA_KINDS, PERSONA_VISIBILITY, REQ_OPS,
  SKY_SEASON_RULES, SKY_SEASONS, SKY_TIMES, SKY_WEATHERS, STATE_KINDS, STATE_TARGETS, TEMPERS, WORLD_BASES, WORLD_FORMAT, WORLD_LANGS,
  validateWorld, withEngineKeys, type World, type WorldError, type WorldTier,
} from '@brnd-corp/altr-world-format';

/** 등급을 고르지 않았을 때 tier 칸에 붙이는 편집기 전용 오류 코드(형식 검사기는 등급이 없으면 teen 으로 본다). */
export const TIER_REQUIRED = 'tier_required';

/** 편집 중인 문서. 모양은 World 이지만 아직 검사를 통과하지 않은 값이 들어 있을 수 있다. */
export type WorldDraft = World;

export interface WorldGameState {
  /** 편집 중인 문서(엔진 키 표는 저장할 때 채운다). */
  readonly doc: WorldDraft;
  /** 지난번에 저장한 문서. 엔진 키를 이어받는다. */
  readonly prev: unknown;
  /** 검사 오류. 등급을 안 골랐으면 tier 칸 오류가 앞에 붙는다. */
  readonly errors: readonly WorldError[];
  /** 검사를 통과한 정규화 문서(엔진 키 포함). 오류가 있으면 null. */
  readonly world: World | null;
  /** 정규화 문서의 UTF-8 바이트 수. 오류가 있으면 null. */
  readonly bytes: number | null;
  readonly tierChosen: boolean;
  /** 내보내기·올리기 버튼을 막을지. 등급 미선택이거나 오류가 하나라도 있으면 true. */
  readonly exportDisabled: boolean;
}

export interface WorldGameOptions {
  readonly prev?: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** 빈 세계. 이름·인물 같은 필수 칸이 비어 있어 처음에는 오류가 난다. */
export function blankWorld(): WorldDraft {
  return { format: WORLD_FORMAT, name: '', tagline: '', lang: 'ko', lore: '', npcs: [], episodes: [] };
}

function evaluate(doc: WorldDraft, prev: unknown): WorldGameState {
  const tierChosen = doc.tier !== undefined;
  const result = validateWorld(withEngineKeys(doc, prev), { prev });
  const own: WorldError[] = tierChosen ? [] : [{ path: 'tier', code: TIER_REQUIRED, message: '' }];
  const errors = result.ok ? own : [...own, ...result.errors];
  return {
    doc, prev, errors, tierChosen,
    world: result.ok ? result.world : null,
    bytes: result.ok ? result.bytes : null,
    exportDisabled: !tierChosen || !result.ok,
  };
}

/** 편집을 시작한다. 문서(변환기 결과·에이전트가 쓴 world.json)가 객체가 아니면 빈 세계로 시작한다. */
export function createWorldGame(input?: unknown, options: WorldGameOptions = {}): WorldGameState {
  const doc = isRecord(input) ? structuredClone(input) as unknown as WorldDraft : blankWorld();
  return evaluate(doc, options.prev);
}

/** 사본 위에서 recipe 로 고치고 다시 검사한다. 원래 상태는 그대로 둔다. */
export function editWorld(state: WorldGameState, recipe: (draft: WorldDraft) => void): WorldGameState {
  const draft = structuredClone(state.doc);
  recipe(draft);
  return evaluate(draft, state.prev);
}

export function chooseTier(state: WorldGameState, tier: WorldTier): WorldGameState {
  return editWorld(state, draft => { draft.tier = tier; });
}

/** 선택 칸에 값을 넣는다. 빈 글·빈 목록·undefined 면 키를 지워 형식에 없는 빈 값이 남지 않게 한다. */
export function setOptional(target: object, key: string, value: unknown): void {
  const record = target as Record<string, unknown>;
  if (isEmptyValue(value)) delete record[key];
  else record[key] = value;
}

export type PathPart = string | number;

/** 칸 경로('npcs[0].leave.temper')를 조각(['npcs', 0, 'leave', 'temper'])으로. 검사기 오류 경로와 같은 모양이다. */
export function parsePath(path: string): PathPart[] {
  return path.replace(/\[(\d+)\]/g, '.$1.').split('.').filter(Boolean).map(part => /^\d+$/.test(part) ? Number(part) : part);
}

/** 칸 경로의 값. 중간 칸이 없으면 undefined. */
export function getAt(doc: unknown, path: string): unknown {
  let at: unknown = doc;
  for (const part of parsePath(path)) {
    if (typeof at !== 'object' || at === null) return undefined;
    at = (at as Record<PathPart, unknown>)[part];
  }
  return at;
}

const isEmptyValue = (value: unknown): boolean => value === undefined || value === '' || (Array.isArray(value) && value.length === 0)
  || (isRecord(value) && Object.keys(value).length === 0);

/**
 * 칸 경로에 값을 넣는다. 없는 중간 묶음은 만든다(다음 조각이 수면 목록).
 * optional 이면 빈 값일 때 키를 지우고, 그래서 비게 된 윗 묶음(객체 칸)도 차례로 지운다. 목록 항목은 지우지 않는다.
 */
export function setAt(doc: object, path: string, value: unknown, options: { optional?: boolean } = {}): void {
  const parts = parsePath(path);
  const chain: Record<PathPart, unknown>[] = [doc as Record<PathPart, unknown>];
  for (let i = 0; i < parts.length - 1; i += 1) {
    const parent = chain[i]!;
    const part = parts[i]!;
    if (typeof parent[part] !== 'object' || parent[part] === null) {
      if (options.optional && isEmptyValue(value)) return;
      parent[part] = typeof parts[i + 1] === 'number' ? [] : {};
    }
    chain.push(parent[part] as Record<PathPart, unknown>);
  }
  const last = parts[parts.length - 1]!;
  const holder = chain[chain.length - 1]!;
  if (!(options.optional && isEmptyValue(value))) { holder[last] = value; return; }
  delete holder[last];
  for (let i = chain.length - 1; i > 0; i -= 1) {
    const part = parts[i - 1]!;
    if (typeof part === 'number' || Array.isArray(chain[i]) || !isEmptyValue(chain[i])) break;
    delete chain[i - 1]![part];
  }
}

/** 글로 받은 값(상태 처음 값·조건 값)을 수·참거짓·글로 읽는다. 빈 글은 undefined. */
export function parseLoose(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (trimmed === 'true' || trimmed === 'false') return trimmed === 'true';
  return text;
}

/**
 * 값 칸의 글을 칸 종류에 맞춰 읽는다. 글·고르기(text·enum) 종류면 '12'·'true' 도 글로 두고,
 * 수 종류면 수로 읽을 수 있을 때만 수로 바꾼다(아니면 글을 남겨 검사기가 알린다). 종류를 모르면 parseLoose.
 */
export function parseAs(text: string, kind: string | undefined): unknown {
  if (kind === undefined) return parseLoose(text);
  if (text.trim() === '') return undefined;
  if (kind === 'number') return /^-?\d+(\.\d+)?$/.test(text.trim()) ? Number(text.trim()) : text;
  return text;
}

/** 그 칸 경로에 붙은 오류. */
export function errorsAt(state: Pick<WorldGameState, 'errors'>, path: string): WorldError[] {
  return state.errors.filter(error => error.path === path);
}

/** 칸 경로('npcs[0].age')를 화면 요소 id('wg-npcs-0-age')로. 문서 전체('')는 'wg-root'. */
export function fieldId(path: string): string {
  if (path === '') return 'wg-root';
  return `wg-${path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean).join('-')}`;
}

/** 칸 경로를 한 단계 위로('npcs[0].age' → 'npcs[0]' → 'npcs' → ''). 맨 위면 null. */
function parentPath(path: string): string | null {
  if (path === '') return null;
  const index = /\[\d+\]$/.test(path) ? path.lastIndexOf('[') : path.lastIndexOf('.');
  return index < 0 ? '' : path.slice(0, index);
}

/** 오류를 눌렀을 때 옮겨 갈 요소 id. 그 칸이 화면에 없으면 가장 가까운 윗칸, 아무것도 없으면 null. */
export function jumpTarget(path: string, exists: (id: string) => boolean): string | null {
  for (let at: string | null = path; at !== null && at !== ''; at = parentPath(at)) {
    const id = fieldId(at);
    if (exists(id)) return id;
  }
  return null;
}

/** 편집기 구역. 한 번에 한 구역만 그리므로 오류로 옮겨 갈 때 먼저 그 구역을 연다. */
export const WORLD_SECTIONS = ['basics', 'flow', 'cast', 'play', 'check'] as const;
export type WorldSection = (typeof WORLD_SECTIONS)[number];

const SECTION_OF_TOP: Readonly<Record<string, WorldSection>> = {
  episodes: 'flow', states: 'flow', endings: 'flow', direction: 'flow', items: 'flow', flow: 'flow',
  npcs: 'cast', acts: 'cast', sky: 'cast',
  roles: 'play', play: 'play', persona: 'play',
  tier: 'check',
};

/** 칸 경로가 속한 구역. 에피소드의 물어볼 말(episodes[].ask)은 플레이어 구역, 나머지 에피소드 칸은 흐름 구역. */
export function sectionOf(path: string): WorldSection {
  const [top, , field] = parsePath(path);
  if (top === 'episodes' && field === 'ask') return 'play';
  return SECTION_OF_TOP[String(top)] ?? 'basics';
}

/** 문구가 따로 있는 오류 코드. 형식 검사기의 코드와 편집기 전용 코드(tier_required). */
export const ERROR_CODES = [
  TIER_REQUIRED, 'too_large', 'bad_json', 'type', 'required', 'unknown_field', 'bad_text', 'too_long', 'url', 'count',
  'count_player', 'count_npc', 'bad_id', 'bad_ref', 'bad_cast', 'duplicate', 'duplicate_key', 'tier_age', 'cycle',
  'key_changed', 'bad_format', 'bad_effect', 'bad_start', 'bad_order', 'bad_key', 'bad_age', 'bad_at', 'bad_block',
  'bad_icon', 'bad_kind', 'bad_lang', 'bad_n', 'bad_npcs', 'bad_op', 'bad_pace', 'bad_pos', 'bad_pos_key', 'bad_range',
  'bad_rarity', 'bad_state', 'bad_tier', 'bad_turns', 'bad_value', 'bad_values',
  'bad_base', 'bad_temper', 'bad_visibility', 'bad_strength', 'bad_target', 'bad_time', 'bad_season', 'bad_seasonAt', 'bad_weather',
  'bad_dayMinutes', 'bad_seasonTurns', 'other',
] as const;

const KNOWN_CODES: ReadonlySet<string> = new Set(ERROR_CODES);

/** 오류 코드의 문구 키. 표에 없는 코드는 일반 문구(err_other). */
export function errorKey(code: string): string {
  return `studio-world.err_${KNOWN_CODES.has(code) ? code : 'other'}`;
}

/** 고르기 칸의 값 묶음. 값은 형식 값 그대로 저장하고, 화면에는 optionKey 문구로 보인다. */
export const OPTION_GROUPS: Readonly<Record<string, readonly string[]>> = {
  lang: WORLD_LANGS, base: WORLD_BASES, epKind: EPISODE_KINDS, actKind: ACT_KINDS, temper: TEMPERS,
  skyTime: SKY_TIMES, season: SKY_SEASON_RULES, seasonAt: SKY_SEASONS, weather: SKY_WEATHERS,
  stateKind: STATE_KINDS, stateTarget: STATE_TARGETS, op: REQ_OPS, strength: DIRECTION_STRENGTHS,
  personaKind: PERSONA_KINDS, visibility: PERSONA_VISIBILITY,
  source: Object.keys(ITEM_SOURCE_FIELDS), use: Object.keys(ITEM_USE_FIELDS),
};

/** 문구 키에 넣을 수 없는 형식 값(한글 에피소드 종류)의 영문 이름. */
const OPTION_SLUG: Readonly<Record<string, string>> = { '에피소드': 'episode', '던전': 'dungeon' };

/** 고르기 값의 문구 키(영역 이름 없이). */
export function optionKey(group: string, value: string): string {
  return `opt_${group}_${OPTION_SLUG[value] ?? value}`;
}

/** 고르기 값 문구 키 전부. */
export const OPTION_KEYS: readonly string[] = Object.entries(OPTION_GROUPS).flatMap(([group, values]) => values.map(value => optionKey(group, value)));

/** 세계 게임 편집기 문구 영역. */
export const AREA = 'studio-world';

/** 편집기 화면이 쓰는 문구 키(오류 코드 문구 제외). 다섯 언어 묶음에 모두 있어야 한다. */
export const WORLD_GAME_MESSAGE_KEYS = [
  'title', 'sectionBasics', 'sectionFlow', 'sectionCast', 'sectionPlay', 'sectionCheck',
  'name', 'tagline', 'lang', 'lore', 'base', 'none', 'add', 'remove', 'empty', 'removeField',
  'goal', 'goalText', 'goalAt', 'goalTurns', 'goalSteps', 'flowPos', 'flowPosClear',
  'id', 'label', 'text', 'kind', 'value', 'values', 'commaHint',
  'episodes', 'episode', 'epName', 'cast', 'premise', 'opening', 'epKind', 'beats', 'main',
  'endings', 'ending', 'endingText', 'effects', 'effect', 'effectState', 'effectNpc', 'effectAdd', 'effectSet',
  'requires', 'requiresAll', 'requiresEp', 'requiresEnds', 'requiresState', 'requiresItem', 'requiresOp',
  'states', 'state', 'stateTarget', 'stateKind', 'stateMin', 'stateMax', 'stateInit', 'stateRule', 'stateShow',
  'worldEndings', 'worldEnding', 'worldEndingScene',
  'direction', 'directionTarget', 'directionStrength', 'directionPace',
  'items', 'item', 'itemRarity', 'itemIcon', 'itemSources', 'itemUses', 'refKind', 'refEp', 'refNpc', 'refEnding', 'refState', 'refN', 'refAdd',
  'flow', 'flowStrict', 'flowKeys', 'flowKeysEmpty',
  'npcs', 'npc', 'age', 'persona', 'speech', 'role', 'greeting', 'suggest',
  'leave', 'leaveTemper', 'leaveHurt', 'leaveBlock',
  'arc', 'arcEnding', 'stages', 'stageState', 'stageAt', 'memories', 'memoryWhen',
  'acts', 'act', 'actDesc', 'sky', 'skyTime', 'skyDayMinutes', 'skyAt', 'skySeason', 'skySeasonAt', 'skySeasonTurns', 'skyWeather',
  'roles', 'roleIntro', 'play', 'playStart', 'playPick',
  'personaFields', 'personaField', 'personaVisibility', 'personaNpcs', 'personaAsk', 'personaRequired', 'episodeAsk',
  'tier', 'tierTeen', 'tierGeneral', 'tierAdult', 'tierTeenHint', 'tierGeneralHint', 'tierAdultHint',
  'errors', 'errorsNone', 'errorCount', 'jump', 'export', 'exportBlockedTier', 'exportBlockedErrors', 'exportReady',
  // 작품 초안 저장·불러오기·변환 보고(WorldPanel·useWorldGame)
  'exportRejected', 'draftLoading', 'draftFromFile', 'draftFromPack', 'draftLoadFailed', 'draftSaving', 'draftSaved', 'draftUnsaved', 'draftRejected',
  'tooLongPlain', 'idChoices',
  'reimport', 'reimportConfirm', 'reimportYes', 'reimportNo', 'reportTitle', 'reportFilled', 'reportTruncated', 'reportDropped', 'reportLength', 'ratingAdultWarn',
] as const;

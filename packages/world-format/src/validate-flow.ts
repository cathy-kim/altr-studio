/**
 * 흐름 칸 판정. 세계를 게임으로 만드는 칸들이다:
 * 에피소드 쪽(결말과 결말 효과, 잠금 조건, 본편 표시), 인물 쪽(대화 잠금, 엔딩별 몫, 관계 단계, 기억),
 * 세계 쪽(상태값, 세계 엔딩, 방향, 아이템, 편집 그래프 좌표, 엔진 키 표), 그리고 에피소드 잠금의 순환.
 * 다른 개체를 가리키는 칸은 Checker.defer 로 모두 읽은 다음에 확인한다.
 */
import { absent, type Checker, intIn, isRecord, type Rec } from './checker.ts';
import {
  DIRECTION_STRENGTHS, ENGINE_KEY_PATTERN, FLOW_LIMITS, ICON_PATTERN, ID_PATTERN, ITEM_SOURCE_FIELDS, ITEM_USE_FIELDS, NEAREST,
  POS_KEY_PATTERN, REQ_OPS, STATE_KINDS, STATE_TARGETS, TAG_BREAKERS,
} from './limits.ts';
import { codePoints, CONTROL_CHARS, hasUrl } from './normalize.ts';
import type {
  World, WorldDirection, WorldEnding, WorldEpisode, WorldFlow, WorldItem, WorldItemRef, WorldNpc, WorldRequires, WorldState,
  WorldStateEffect,
} from './types.ts';

const requireLimits = FLOW_LIMITS.requires;
const endingLimits = FLOW_LIMITS.endings;
const stateLimits = FLOW_LIMITS.states;
const worldEndingLimits = FLOW_LIMITS.worldEndings;
const itemLimits = FLOW_LIMITS.items;
const stageLimits = FLOW_LIMITS.stages;
const graphLimits = FLOW_LIMITS.flow;
const directionLimits = FLOW_LIMITS.direction;

const present = (o: Rec, key: string): boolean => !absent(o[key]);
const STATE_MISMATCH = { note: '이 상태가 받을 수 있는 값(종류·범위·값 목록)이 아닙니다' };

/** 상태 s 가 value 를 값으로 가질 수 있는지. */
function acceptsValue(s: WorldState, value: unknown): boolean {
  switch (s.kind) {
    case 'number': return intIn(value, s.min, s.max);
    case 'enum': return (s.values ?? []).includes(value as string);
    default:
      return typeof value === 'string' && codePoints(value) <= requireLimits.text
        && !CONTROL_CHARS.test(value) && !hasUrl(value) && !TAG_BREAKERS.test(value);
  }
}

/** 에피소드 ep 의 결말 가운데 id 가 있는지 보는 함수. ep 자체가 없으면 그쪽 오류가 따로 나므로 참으로 둔다. */
function endingIn(c: Checker, ep: string | undefined): (id: string) => boolean {
  return id => {
    const episode = c.episodes.get(ep ?? '');
    if (!episode) return true;
    return (episode.endings ?? []).some(end => end.id === id);
  };
}

/**
 * 상태를 가리키는 칸을 나중에 확인한다. 상태가 있어야 하고, 인물 상태면 어느 인물인지(npc)가 있어야 하며
 * 그 인물이 실제로 있어야 한다. 주인공 상태에 npc 를 붙이면 틀렸다. 그다음 more(s) 로 값을 본다.
 */
function laterStateCheck(c: Checker, holder: { npc?: string }, stateId: string, idPath: string, at: string, more: (s: WorldState) => void): void {
  c.defer(() => {
    const s = c.states.get(stateId);
    if (!s) {
      if (stateId) c.fail(idPath, 'bad_ref', { name: stateId });
      return;
    }
    const npcPath = `${at}.npc`;
    if (s.target === 'npc') {
      if (!holder.npc) c.fail(npcPath, 'required');
      else if (!c.npcIds.has(holder.npc)) c.fail(npcPath, 'bad_ref', { name: holder.npc });
    } else if (s.target === 'player' && holder.npc) {
      c.fail(npcPath, 'bad_ref', { name: holder.npc, note: '주인공 상태는 특정 인물에 묶이지 않습니다' });
    }
    more(s);
  });
}

type EpisodeCondition = NonNullable<WorldRequires['all']>[number];
type StateCondition = NonNullable<WorldRequires['state']>[number];

/** 조건 묶음(잠금·도달·기억 조건): 마친 에피소드(all)·상태 비교(state)·가진 아이템(item). */
export function readRequires(c: Checker, value: unknown, at: string): WorldRequires {
  const out: WorldRequires = {};
  const cond = c.shape(value, at, ['all', 'state', 'item']);
  if (!cond) return out;
  if (present(cond, 'all')) {
    out.all = c.array(cond, 'all', `${at}.all`, false, 0, requireLimits.all).map((entry, j) => {
      const where = `${at}.all[${j}]`;
      const done = {} as EpisodeCondition;
      const src = c.shape(entry, where, ['ep', 'ends']);
      if (!src) return done;
      done.ep = c.ref(src.ep, `${where}.ep`, id => c.episodes.has(id));
      if (present(src, 'ends')) {
        const known = endingIn(c, done.ep);
        done.ends = c.array(src, 'ends', `${where}.ends`, false, 1, endingLimits.max).map((end, k) => c.ref(end, `${where}.ends[${k}]`, known));
      }
      return done;
    });
  }
  if (present(cond, 'state')) {
    out.state = c.array(cond, 'state', `${at}.state`, false, 0, requireLimits.state).map((entry, j) => {
      const where = `${at}.state[${j}]`;
      const test = {} as StateCondition;
      const src = c.shape(entry, where, ['id', 'npc', 'op', 'value']);
      if (!src) return test;
      test.id = c.refId(src.id, `${where}.id`);
      if (present(src, 'npc')) test.npc = c.refId(src.npc, `${where}.npc`);
      if ((REQ_OPS as readonly unknown[]).includes(src.op)) test.op = src.op as StateCondition['op'];
      else c.fail(`${where}.op`, 'bad_op', { allowed: REQ_OPS });
      test.value = src.value;
      laterStateCheck(c, test, test.id, `${where}.id`, where, s => {
        if (!acceptsValue(s, test.value)) c.fail(`${where}.value`, 'bad_value', STATE_MISMATCH);
        const ordering = test.op === 'gte' || test.op === 'lte';
        if (ordering && s.kind !== 'number') c.fail(`${where}.op`, 'bad_op', { note: 'gte·lte 비교는 숫자 상태에서만 됩니다' });
      });
      return test;
    });
  }
  if (present(cond, 'item')) {
    out.item = c.array(cond, 'item', `${at}.item`, false, 0, requireLimits.item).map((entry, k) => c.ref(entry, `${at}.item[${k}]`, id => c.items.has(id)));
  }
  return out;
}

/** 결말 효과 하나: 상태에 더하거나(add) 값을 바꾼다(set). */
function readEffect(c: Checker, value: unknown, where: string): WorldStateEffect {
  const effect = {} as WorldStateEffect;
  const src = c.shape(value, where, ['state', 'npc', 'add', 'set']);
  if (!src) return effect;
  effect.state = c.refId(src.state, `${where}.state`);
  if (present(src, 'npc')) effect.npc = c.refId(src.npc, `${where}.npc`);
  const span = stateLimits.range;
  const adds = present(src, 'add');
  const sets = present(src, 'set');
  if (adds === sets) c.fail(where, 'bad_effect');
  else if (sets) effect.set = src.set;
  else if (intIn(src.add, -span, span)) effect.add = src.add;
  else c.fail(`${where}.add`, 'bad_value', { lo: -span, hi: span });
  laterStateCheck(c, effect, effect.state, `${where}.state`, where, s => {
    if ('add' in effect && s.kind !== 'number') c.fail(`${where}.add`, 'bad_value', { note: '더하기(add)는 숫자 상태에만 됩니다' });
    if ('set' in effect && !acceptsValue(s, effect.set)) c.fail(`${where}.set`, 'bad_value', STATE_MISMATCH);
  });
  return effect;
}

type Stage = NonNullable<WorldNpc['stages']>[number];
type Memory = NonNullable<WorldNpc['memories']>[number];

/** 인물의 흐름 칸: 대화 잠금·세계 엔딩별 몫·관계 단계·기억. */
export function readNpcFlow(c: Checker, src: Rec, at: string, npc: WorldNpc): void {
  if (present(src, 'requires')) npc.requires = readRequires(c, src.requires, `${at}.requires`);
  if (present(src, 'arc')) {
    npc.arc = c.array(src, 'arc', `${at}.arc`, false, 0, FLOW_LIMITS.arc.max).map((entry, j) => {
      const where = `${at}.arc[${j}]`;
      const part = c.shape(entry, where, ['ending', 't']);
      if (!part) return {} as NonNullable<WorldNpc['arc']>[number];
      return {
        ending: c.ref(part.ending, `${where}.ending`, id => c.worldEndings.has(id)),
        t: c.text(part, 't', `${where}.t`, true, FLOW_LIMITS.arc.t),
      };
    });
  }
  if (present(src, 'stages')) {
    const stages: Stage[] = c.array(src, 'stages', `${at}.stages`, false, 0, stageLimits.max).map((entry, j) => {
      const where = `${at}.stages[${j}]`;
      const step = c.shape(entry, where, ['state', 'at', 'name', 'speech']);
      if (!step) return {} as Stage;
      return {
        state: c.refId(step.state, `${where}.state`),
        at: step.at as number,
        name: c.text(step, 'name', `${where}.name`, true, stageLimits.name),
        speech: c.text(step, 'speech', `${where}.speech`, true, stageLimits.speech),
      };
    });
    npc.stages = stages;
    c.defer(() => {
      const first = stages[0];
      stages.forEach((stage, j) => {
        const where = `${at}.stages[${j}]`;
        if (!stage.state) return;
        const s = c.states.get(stage.state);
        if (!s) c.fail(`${where}.state`, 'bad_ref', { name: stage.state });
        else if (s.target !== 'npc' || s.kind !== 'number') c.fail(`${where}.state`, 'bad_state', { note: '관계 단계는 인물에 붙는 숫자 상태로 나눕니다' });
        else if (!intIn(stage.at, s.min, s.max)) c.fail(`${where}.at`, 'bad_at', { lo: s.min as number, hi: s.max as number });
        if (j === 0) return;
        const before = stages[j - 1]!;
        if (stage.state !== first?.state) c.fail(`${where}.state`, 'bad_state', { note: '한 인물의 관계 단계는 모두 한 상태를 기준으로 합니다' });
        else if (Number.isInteger(stage.at) && Number.isInteger(before.at) && stage.at <= before.at) c.fail(`${where}.at`, 'bad_order');
      });
    });
  }
  if (present(src, 'memories')) {
    const seen = new Set<string>();
    npc.memories = c.array(src, 'memories', `${at}.memories`, false, 0, FLOW_LIMITS.memories.max).map((entry, j) => {
      const where = `${at}.memories[${j}]`;
      const mem = c.shape(entry, where, ['id', 't', 'when']);
      if (!mem) return {} as Memory;
      const id = c.ownId(mem, `${where}.id`);
      if (id && seen.has(id)) c.fail(`${where}.id`, 'duplicate', { name: id });
      if (id) seen.add(id);
      const memory: Memory = { id, t: c.text(mem, 't', `${where}.t`, true, FLOW_LIMITS.memories.t) };
      if (present(mem, 'when')) memory.when = readRequires(c, mem.when, `${where}.when`);
      return memory;
    });
  }
}

type EpisodeEnding = NonNullable<WorldEpisode['endings']>[number];

/** 에피소드의 흐름 칸: 결말(효과 포함)·잠금 조건·본편 표시. */
export function readEpisodeFlow(c: Checker, src: Rec, at: string, episode: WorldEpisode): void {
  if (present(src, 'endings')) {
    const seen = new Set<string>();
    episode.endings = c.array(src, 'endings', `${at}.endings`, false, 0, endingLimits.max).map((entry, j) => {
      const where = `${at}.endings[${j}]`;
      const end = c.shape(entry, where, ['id', 'name', 't', 'effects']);
      if (!end) return {} as EpisodeEnding;
      const id = c.ownId(end, `${where}.id`);
      if (id && seen.has(id)) c.fail(`${where}.id`, 'duplicate', { name: id });
      if (id) seen.add(id);
      const result: EpisodeEnding = {
        id,
        name: c.text(end, 'name', `${where}.name`, true, endingLimits.name),
        t: c.text(end, 't', `${where}.t`, false, endingLimits.t),
      };
      if (present(end, 'effects')) {
        result.effects = c.array(end, 'effects', `${where}.effects`, false, 0, endingLimits.effects).map((fx, k) => readEffect(c, fx, `${where}.effects[${k}]`));
      }
      return result;
    });
  }
  if (present(src, 'requires')) episode.requires = readRequires(c, src.requires, `${at}.requires`);
  c.flag(src, 'main', `${at}.main`, episode);
}

const STATE_KEYS = ['id', 'name', 'target', 'kind', 'values', 'min', 'max', 'init', 'rule', 'main', 'show'];

function readStates(c: Checker, doc: Rec): WorldState[] {
  const states: WorldState[] = [];
  c.array(doc, 'states', 'states', false, 0, stateLimits.player + stateLimits.npc).forEach((entry, i) => {
    const at = `states[${i}]`;
    const src = c.shape(entry, at, STATE_KEYS);
    if (!src) return;
    const id = c.ownId(src, `${at}.id`);
    if (id && c.states.has(id)) c.fail(`${at}.id`, 'duplicate', { name: id });
    const state = { id, name: c.text(src, 'name', `${at}.name`, true, stateLimits.name) } as WorldState;
    const loose = state as unknown as Rec;
    for (const [key, allowed] of [['target', STATE_TARGETS], ['kind', STATE_KINDS]] as const) {
      if (present(src, key)) loose[key] = c.pick(src, key, `${at}.${key}`, allowed);
      else c.fail(`${at}.${key}`, 'required');
    }
    if (present(src, 'values') && state.kind !== 'enum') c.fail(`${at}.values`, 'bad_values', { note: 'values 목록은 kind 가 enum 일 때만 둡니다' });
    if ((present(src, 'min') || present(src, 'max')) && state.kind !== 'number') c.fail(`${at}.min`, 'bad_range', { note: 'min·max 범위는 kind 가 number 일 때만 둡니다' });
    if (state.kind === 'enum') {
      state.values = c.array(src, 'values', `${at}.values`, true, stateLimits.valuesMin, stateLimits.valuesMax).map((v, j) => {
        const word = c.textOf(v, `${at}.values[${j}]`, true, stateLimits.value);
        if (TAG_BREAKERS.test(word)) c.fail(`${at}.values[${j}]`, 'bad_value', { note: '값 안에 : [ ] 글자는 들어갈 수 없습니다' });
        return word;
      });
    }
    if (state.values && new Set(state.values).size !== state.values.length) c.fail(`${at}.values`, 'duplicate', { name: 'values' });
    if (state.kind === 'number') {
      const span = stateLimits.range;
      state.min = (src.min ?? stateLimits.defaultMin) as number;
      state.max = (src.max ?? stateLimits.defaultMax) as number;
      const ordered = intIn(state.min, -span, span) && intIn(state.max, -span, span) && state.min < state.max;
      if (!ordered) c.fail(`${at}.min`, 'bad_range', { note: `min·max 는 -${span}~${span} 정수이고 min 이 더 작아야 합니다` });
    }
    if (src.init === undefined) c.fail(`${at}.init`, 'required');
    else if (state.kind && !acceptsValue(state, src.init)) c.fail(`${at}.init`, 'bad_value', STATE_MISMATCH);
    else state.init = src.init;
    if (present(src, 'rule')) state.rule = c.text(src, 'rule', `${at}.rule`, false, stateLimits.rule);
    c.flag(src, 'main', `${at}.main`, state);
    c.flag(src, 'show', `${at}.show`, state);
    if (id) c.states.set(id, state);
    states.push(state);
  });
  for (const target of STATE_TARGETS) {
    const cap = stateLimits[target];
    if (states.filter(s => s.target === target).length > cap) c.fail('states', `count_${target}`, { hi: cap });
  }
  return states;
}

function readWorldEndings(c: Checker, doc: Rec): WorldEnding[] {
  const entries = c.array(doc, 'endings', 'endings', false, 0, worldEndingLimits.max);
  if (entries.length > 0 && entries.length < worldEndingLimits.min) {
    c.fail('endings', 'count', { lo: worldEndingLimits.min, hi: worldEndingLimits.max, actual: entries.length, note: '세계 엔딩을 아예 두지 않아도 됩니다' });
  }
  const endings: WorldEnding[] = [];
  entries.forEach((entry, i) => {
    const at = `endings[${i}]`;
    const src = c.shape(entry, at, ['id', 'name', 't', 'when', 'scene']);
    if (!src) return;
    const id = c.ownId(src, `${at}.id`);
    const taken = c.worldEndings.has(id) || id === NEAREST;
    if (id && taken) c.fail(`${at}.id`, 'duplicate', { name: id });
    if (id) c.worldEndings.add(id);
    const ending = {
      id,
      name: c.text(src, 'name', `${at}.name`, true, worldEndingLimits.name),
      t: c.text(src, 't', `${at}.t`, false, worldEndingLimits.t),
    } as WorldEnding;
    if (present(src, 'when')) ending.when = readRequires(c, src.when, `${at}.when`);
    else c.fail(`${at}.when`, 'required');
    ending.scene = c.text(src, 'scene', `${at}.scene`, false, worldEndingLimits.scene);
    endings.push(ending);
  });
  return endings;
}

function readDirection(c: Checker, doc: Rec): WorldDirection | null {
  if (!present(doc, 'direction')) return null;
  const src = c.shape(doc.direction, 'direction', ['target', 'strength', 'pace']);
  if (!src) return null;
  const direction: WorldDirection = {};
  if (present(src, 'target')) direction.target = c.ref(src.target, 'direction.target', id => id === NEAREST || c.worldEndings.has(id));
  if (present(src, 'strength')) direction.strength = c.pick(src, 'strength', 'direction.strength', DIRECTION_STRENGTHS) as WorldDirection['strength'];
  if (present(src, 'pace')) {
    if (intIn(src.pace, directionLimits.paceMin, directionLimits.paceMax)) direction.pace = src.pace;
    else c.fail('direction.pace', 'bad_pace', { lo: directionLimits.paceMin, hi: directionLimits.paceMax });
  }
  return direction;
}

type FieldTable = Readonly<Record<string, readonly string[]>>;

/**
 * 아이템을 얻는 곳·쓰는 곳 하나. kind 가 받는 칸을 정한다.
 * kind 는 객체 키로 바꿔 찾는다(Object.hasOwn 과 같은 변환이라 ['start'] 같은 값도 'start' 로 읽힌다).
 * 필수 칸 판단(mustHave)과 결과의 kind 는 바꾸기 전 값을 그대로 쓴다(서버와 같은 판정).
 */
function readItemLink(c: Checker, value: unknown, where: string, table: FieldTable, mustHave: (kind: unknown, field: string) => boolean): WorldItemRef | null {
  if (!isRecord(value)) { c.fail(where, 'type', { want: 'object' }); return null; }
  if (!Object.hasOwn(table, value.kind as PropertyKey)) {
    c.fail(`${where}.kind`, 'bad_kind', { allowed: Object.keys(table) });
    return null;
  }
  const kindKey = String(value.kind);
  const fields = table[kindKey]!;
  const link = { kind: value.kind } as WorldItemRef;
  c.noExtra(value, ['kind', ...fields], where);
  const span = stateLimits.range;
  for (const field of fields) {
    const path = `${where}.${field}`;
    if (!present(value, field)) {
      if (mustHave(value.kind, field)) c.fail(path, 'required');
      continue;
    }
    switch (field) {
      case 'ep': link.ep = c.ref(value.ep, path, id => c.episodes.has(id)); break;
      case 'npc': link.npc = c.ref(value.npc, path, id => c.npcIds.has(id)); break;
      case 'ending': {
        const known = 'ep' in link ? endingIn(c, link.ep) : (id: string) => c.worldEndings.has(id);
        link.ending = c.ref(value.ending, path, known);
        break;
      }
      case 'state': link.state = c.refId(value.state, path); break;
      case 't': link.t = c.text(value, 't', path, true, itemLimits.t); break;
      case 'n':
        if (intIn(value.n, -itemLimits.like, itemLimits.like) && value.n !== 0) link.n = value.n;
        else c.fail(path, 'bad_n', { note: `-${itemLimits.like}~${itemLimits.like} 가운데 0 을 뺀 정수입니다` });
        break;
      case 'add':
        if (intIn(value.add, -span, span)) link.add = value.add;
        else c.fail(path, 'bad_value', { lo: -span, hi: span });
        break;
    }
  }
  return link;
}

const isLink = (link: WorldItemRef | null): link is WorldItemRef => link !== null;

function readItems(c: Checker, doc: Rec): WorldItem[] {
  const items: WorldItem[] = [];
  c.array(doc, 'items', 'items', false, 0, itemLimits.max).forEach((entry, i) => {
    const at = `items[${i}]`;
    const src = c.shape(entry, at, ['id', 'name', 't', 'rarity', 'icon', 'sources', 'uses']);
    if (!src) return;
    const id = c.ownId(src, `${at}.id`);
    if (id && c.items.has(id)) c.fail(`${at}.id`, 'duplicate', { name: id });
    if (id) c.items.add(id);
    const item = {
      id,
      name: c.text(src, 'name', `${at}.name`, true, itemLimits.name),
      t: c.text(src, 't', `${at}.t`, false, itemLimits.t),
    } as WorldItem;
    if (present(src, 'rarity')) {
      if (intIn(src.rarity, itemLimits.rarityMin, itemLimits.rarityMax)) item.rarity = src.rarity;
      else c.fail(`${at}.rarity`, 'bad_rarity', { lo: itemLimits.rarityMin, hi: itemLimits.rarityMax });
    }
    if (present(src, 'icon')) {
      if (typeof src.icon === 'string' && ICON_PATTERN.test(src.icon)) item.icon = src.icon;
      else c.fail(`${at}.icon`, 'bad_icon', { note: '아이콘 이름은 영문 소문자로 시작하고 소문자·숫자·_·- 만 씁니다(이모지 안 됨)' });
    }
    item.sources = c.array(src, 'sources', `${at}.sources`, false, 0, itemLimits.sources)
      .map((s, j) => readItemLink(c, s, `${at}.sources[${j}]`, ITEM_SOURCE_FIELDS, () => true))
      .filter(isLink);
    // 쓰임에서 key 는 ep·npc 가운데 하나만, state 의 npc 는 인물 상태일 때만 필요하다.
    const useNeeds = (kind: unknown, field: string): boolean => kind !== 'key' && !(kind === 'state' && field === 'npc');
    item.uses = c.array(src, 'uses', `${at}.uses`, false, 0, itemLimits.uses).map((u, j) => {
      const where = `${at}.uses[${j}]`;
      const link = readItemLink(c, u, where, ITEM_USE_FIELDS, useNeeds);
      if (link?.kind === 'key' && Boolean(link.ep) === Boolean(link.npc)) c.fail(where, 'bad_key', { note: 'key 쓰임은 에피소드(ep)나 인물(npc) 하나를 엽니다' });
      if (link?.kind === 'state') {
        laterStateCheck(c, link, link.state ?? '', `${where}.state`, where, s => {
          if (s.kind !== 'number') c.fail(`${where}.add`, 'bad_value', { note: '더하기(add)는 숫자 상태에만 됩니다' });
        });
      }
      return link;
    }).filter(isLink);
    items.push(item);
  });
  return items;
}

type FlowTop = Partial<Pick<World, 'states' | 'endings' | 'direction' | 'items'>>;

/** 세계 쪽 흐름 칸. 문서에 있던 칸만 결과에 싣는다. */
export function readWorldFlow(c: Checker, doc: Rec): FlowTop {
  const out: FlowTop = {};
  if (present(doc, 'states')) out.states = readStates(c, doc);
  if (present(doc, 'endings')) out.endings = readWorldEndings(c, doc);
  const direction = readDirection(c, doc);
  if (direction) out.direction = direction;
  if (present(doc, 'items')) out.items = readItems(c, doc);
  return out;
}

function readGraphPositions(c: Checker, value: unknown): Record<string, [number, number]> | null {
  const table = c.shape(value, 'flow.pos', null);
  if (!table) return null;
  const rows = Object.entries(table);
  if (rows.length > graphLimits.pos) c.fail('flow.pos', 'count', { lo: 0, hi: graphLimits.pos, actual: rows.length });
  const positions: Record<string, [number, number]> = {};
  const span = graphLimits.coord;
  for (const [node, xy] of rows.slice(0, graphLimits.pos)) {
    const where = `flow.pos.${node}`;
    if (!POS_KEY_PATTERN.test(node)) { c.fail(where, 'bad_pos_key', { note: '노드 이름은 start·ep:<id>·end:<ep>:<결말>·wend:<id>·item:<id>·npc:<id> 꼴입니다' }); continue; }
    const pair = Array.isArray(xy) && xy.length === 2 && xy.every(v => intIn(v, -span, span));
    if (pair) positions[node] = [xy[0] as number, xy[1] as number];
    else c.fail(where, 'bad_pos', { note: `좌표는 [x, y] 두 정수이고 각각 -${span}~${span} 입니다` });
  }
  return positions;
}

function readEngineKeyTable(c: Checker, value: unknown, kind: 'ep' | 'npc'): Record<string, string> | null {
  const at = `flow.keys.${kind}`;
  const table = c.shape(value, at, null);
  if (!table) return null;
  const rows = Object.entries(table);
  if (rows.length > graphLimits.keys) c.fail(at, 'count', { lo: 0, hi: graphLimits.keys, actual: rows.length });
  const keys: Record<string, string> = {};
  const used = new Set<string>();
  for (const [id, key] of rows.slice(0, graphLimits.keys)) {
    if (!ID_PATTERN.test(id)) { c.fail(`${at}.${id}`, 'bad_id'); continue; }
    if (typeof key !== 'string' || !ENGINE_KEY_PATTERN[kind].test(key)) { c.fail(`${at}.${id}`, 'bad_key', { name: kind === 'ep' ? 'e' : 'n' }); continue; }
    if (used.has(key)) c.fail(at, 'duplicate_key', { name: key });
    used.add(key);
    keys[id] = key;
  }
  return keys;
}

/** flow 칸: 본편 강제 여부·편집 그래프 좌표·엔진 키 표. */
export function readFlow(c: Checker, doc: Rec): WorldFlow | null {
  if (!present(doc, 'flow')) return null;
  const src = c.shape(doc.flow, 'flow', ['strict', 'pos', 'keys']);
  if (!src) return null;
  const flow: WorldFlow = {};
  c.flag(src, 'strict', 'flow.strict', flow);
  if (present(src, 'pos')) {
    const positions = readGraphPositions(c, src.pos);
    if (positions) flow.pos = positions;
  }
  if (present(src, 'keys')) {
    const tables = c.shape(src.keys, 'flow.keys', ['ep', 'npc']);
    if (tables) {
      flow.keys = {};
      for (const kind of ['ep', 'npc'] as const) {
        if (!present(tables, kind)) continue;
        const keys = readEngineKeyTable(c, tables[kind], kind);
        if (keys) flow.keys[kind] = keys;
      }
    }
  }
  return flow;
}

/** 에피소드 잠금(requires.all)을 따라가다 이미 지나는 중인 에피소드를 다시 만나면 순환이다. */
export function checkCycles(c: Checker): void {
  const visiting = new Set<string>();
  const finished = new Set<string>();
  let looped = false;
  const walk = (id: string): void => {
    if (visiting.has(id)) { looped = true; return; }
    if (finished.has(id)) return;
    visiting.add(id);
    for (const cond of c.episodes.get(id)?.requires?.all ?? []) if (c.episodes.has(cond.ep)) walk(cond.ep);
    visiting.delete(id);
    finished.add(id);
  };
  for (const id of c.episodes.keys()) walk(id);
  if (looped) c.fail('episodes', 'cycle');
}

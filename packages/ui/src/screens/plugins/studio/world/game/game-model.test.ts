import { describe, expect, test } from 'vitest';
import ko from '../../../../../i18n/messages/studio-world.ko.ts';
import {
  ERROR_CODES, TIER_REQUIRED, WORLD_GAME_MESSAGE_KEYS, chooseTier, createWorldGame, editWorld, errorKey, errorsAt, fieldId, getAt, jumpTarget, OPTION_GROUPS, optionKey, parseAs, parseLoose, sectionOf, parsePath, setAt, setOptional,
} from './game-model.ts';

const mira = { id: 'mira', name: '미라', age: 24, persona: '등불 아래 서점 주인.', speech: '천천히 말한다.' };
const valid = { format: 'segye.world/1', name: '등불 거리', lang: 'ko', npcs: [mira], episodes: [] };

describe('세계 게임 편집 상태', () => {
  test('등급을 고르지 않으면 문서가 맞아도 내보내기가 막히고 tier 칸에 등급 오류가 하나 붙는다', () => {
    const state = createWorldGame(valid);
    expect(state.tierChosen).toBe(false);
    expect(state.exportDisabled).toBe(true);
    expect(state.errors).toEqual([expect.objectContaining({ path: 'tier', code: TIER_REQUIRED })]);
  });

  test('등급을 고르면 다시 검사해 오류가 없을 때만 내보내기가 열리고 정규화한 문서와 바이트 수를 준다', () => {
    const state = chooseTier(createWorldGame(valid), 'teen');
    expect(state.tierChosen).toBe(true);
    expect(state.errors).toEqual([]);
    expect(state.exportDisabled).toBe(false);
    expect(state.world?.tier).toBe('teen');
    expect(state.bytes).toBeGreaterThan(0);
  });

  test('바뀔 때마다 검사한다: 칸을 고치면 그 자리 오류가 생기고 고치면 사라진다', () => {
    const ready = chooseTier(createWorldGame(valid), 'general');
    const young = editWorld(ready, draft => { draft.npcs[0]!.age = 17; });
    expect(young.exportDisabled).toBe(true);
    expect(young.errors.map(e => e.path)).toContain('npcs[0].age');
    expect(errorsAt(young, 'npcs[0].age').length).toBeGreaterThan(0);
    const fixed = editWorld(young, draft => { draft.npcs[0]!.age = 30; });
    expect(fixed.errors).toEqual([]);
    expect(fixed.exportDisabled).toBe(false);
  });

  test('편집은 원래 상태를 바꾸지 않는다', () => {
    const before = chooseTier(createWorldGame(valid), 'teen');
    editWorld(before, draft => { draft.name = '바뀐 이름'; });
    expect(before.doc.name).toBe('등불 거리');
  });

  test('문서가 아닌 값에서 시작하면 빈 세계(필수 칸 오류가 있는)로 시작한다', () => {
    const state = createWorldGame('not a world');
    expect(state.doc.format).toBe('segye.world/1');
    expect(state.exportDisabled).toBe(true);
    expect(state.errors.some(e => e.path === 'name' && e.code === 'required')).toBe(true);
  });

  test('저장본(prev)의 엔진 키를 이어받아 흐름 칸이 있는 문서도 키 표를 채워 검사한다', () => {
    const prev = { ...valid, flow: { keys: { ep: {}, npc: { mira: 'n3' } } } };
    const state = chooseTier(createWorldGame({ ...valid, states: [] }, { prev }), 'teen');
    expect(state.errors).toEqual([]);
    expect(state.world?.flow?.keys?.npc?.mira).toBe('n3');
  });

  test('빈 선택 칸은 키를 지워 형식에 없는 빈 값이 남지 않는다', () => {
    const target: Record<string, unknown> = { role: '점원' };
    setOptional(target, 'role', '');
    expect('role' in target).toBe(false);
    setOptional(target, 'suggest', []);
    expect('suggest' in target).toBe(false);
    setOptional(target, 'role', '주인');
    expect(target.role).toBe('주인');
  });
});

describe('칸 경로로 읽고 쓰기', () => {
  test('검사기 오류와 같은 칸 경로를 조각으로 나눈다', () => {
    expect(parsePath('npcs[0].leave.temper')).toEqual(['npcs', 0, 'leave', 'temper']);
    expect(parsePath('tier')).toEqual(['tier']);
  });

  test('경로로 값을 읽고 없는 중간 칸이면 undefined', () => {
    const doc = { npcs: [{ leave: { temper: 'high' } }] };
    expect(getAt(doc, 'npcs[0].leave.temper')).toBe('high');
    expect(getAt(doc, 'npcs[1].leave.temper')).toBeUndefined();
  });

  test('없는 중간 묶음을 만들어 값을 넣는다', () => {
    const doc: Record<string, unknown> = { npcs: [{ id: 'mira' }] };
    setAt(doc, 'npcs[0].leave.block', 60);
    expect(doc).toEqual({ npcs: [{ id: 'mira', leave: { block: 60 } }] });
  });

  test('선택 칸을 비우면 키를 지우고 비게 된 윗 묶음도 지운다(배열 항목은 남긴다)', () => {
    const doc: Record<string, unknown> = { npcs: [{ id: 'mira', leave: { block: 60 } }], sky: { weather: 'rain' } };
    setAt(doc, 'npcs[0].leave.block', undefined, { optional: true });
    setAt(doc, 'sky.weather', '', { optional: true });
    expect(doc).toEqual({ npcs: [{ id: 'mira' }] });
  });

  test('필수 칸은 빈 글도 그대로 둔다(검사기가 required 로 알린다)', () => {
    const doc: Record<string, unknown> = { name: '등불' };
    setAt(doc, 'name', '');
    expect(doc).toEqual({ name: '' });
  });

  test('글로 받은 값을 수·참거짓·글로 읽는다', () => {
    expect(parseLoose('12')).toBe(12);
    expect(parseLoose('-3.5')).toBe(-3.5);
    expect(parseLoose('true')).toBe(true);
    expect(parseLoose('false')).toBe(false);
    expect(parseLoose('친구')).toBe('친구');
    expect(parseLoose('')).toBeUndefined();
  });
});

describe('종류에 맞춰 값 읽기', () => {
  test('글 종류(text·enum)면 숫자·참거짓처럼 보이는 글도 글로 둔다', () => {
    expect(parseAs('12', 'text')).toBe('12');
    expect(parseAs('true', 'enum')).toBe('true');
    expect(parseAs('', 'text')).toBeUndefined();
  });

  test('수 종류면 수로 읽고, 종류를 모르면 parseLoose 와 같다', () => {
    expect(parseAs('12', 'number')).toBe(12);
    expect(parseAs('열둘', 'number')).toBe('열둘');
    expect(parseAs('true', undefined)).toBe(true);
  });
});

describe('칸 경로와 이동', () => {
  test('칸 경로를 화면 id 로 바꾼다', () => {
    expect(fieldId('npcs[0].age')).toBe('wg-npcs-0-age');
    expect(fieldId('')).toBe('wg-root');
  });

  test('오류 경로가 어느 편집 구역의 칸인지 안다(에피소드의 물어볼 말은 플레이어 구역)', () => {
    expect(sectionOf('name')).toBe('basics');
    expect(sectionOf('format')).toBe('basics');
    expect(sectionOf('')).toBe('basics');
    expect(sectionOf('episodes[1].endings[0].id')).toBe('flow');
    expect(sectionOf('flow.keys.ep.first')).toBe('flow');
    expect(sectionOf('items[0].uses[1].npc')).toBe('flow');
    expect(sectionOf('npcs[0].age')).toBe('cast');
    expect(sectionOf('sky.at')).toBe('cast');
    expect(sectionOf('episodes[0].ask[1]')).toBe('play');
    expect(sectionOf('play.start')).toBe('play');
    expect(sectionOf('persona[0].values')).toBe('play');
    expect(sectionOf('tier')).toBe('check');
  });

  test('오류 경로에 맞는 칸이 없으면 가장 가까운 윗칸으로 간다', () => {
    const ids = new Set(['wg-npcs-0', 'wg-npcs-0-age']);
    expect(jumpTarget('npcs[0].age', id => ids.has(id))).toBe('wg-npcs-0-age');
    expect(jumpTarget('npcs[0].leave.block', id => ids.has(id))).toBe('wg-npcs-0');
    expect(jumpTarget('acts[2].label', id => ids.has(id))).toBeNull();
  });
});

describe('문구 키', () => {
  test('편집기가 쓰는 문구 키와 오류 코드 문구가 ko 묶음에 모두 있다', () => {
    const keys = Object.keys(ko);
    for (const key of WORLD_GAME_MESSAGE_KEYS) expect(keys, key).toContain(key);
    for (const code of ERROR_CODES) expect(keys, code).toContain(errorKey(code).slice('studio-world.'.length));
  });

  test('고르기 값마다 번역 문구 키가 ko 묶음에 있고 한글 값은 영문 키로 바꾼다', () => {
    const keys = Object.keys(ko);
    for (const [group, values] of Object.entries(OPTION_GROUPS)) {
      for (const value of values) expect(keys, `${group}:${value}`).toContain(optionKey(group, value));
    }
    expect(optionKey('epKind', '던전')).toBe('opt_epKind_dungeon');
  });

  test('모르는 오류 코드는 일반 문구 키로 간다', () => {
    expect(errorKey('too_long')).toBe('studio-world.err_too_long');
    expect(errorKey('bad_something_new')).toBe('studio-world.err_other');
  });
});

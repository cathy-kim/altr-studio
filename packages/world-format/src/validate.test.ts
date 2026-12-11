import { describe, expect, test } from 'vitest';
import { BASE_CASES, GAME_CASES } from './fixtures/cases.ts';
import { errorKeys, expectedKeys } from './fixtures/run.ts';
import { baseWorld, edit, fullBaseWorld, loose } from './fixtures/worlds.ts';
import { WORLD_MAX_BYTES } from './limits.ts';
import { validateWorld } from './validate.ts';

describe('validateWorld 기본 칸', () => {
  test.each(BASE_CASES.map(c => [c.name, c] as const))('%s', (_name, c) => {
    expect(errorKeys(validateWorld(c.input))).toEqual(expectedKeys(c));
  });
});

describe('validateWorld 게임 칸(acts·sky·leave·tier)', () => {
  test.each(GAME_CASES.map(c => [c.name, c] as const))('%s', (_name, c) => {
    expect(errorKeys(validateWorld(c.input))).toEqual(expectedKeys(c));
  });
});

describe('정규화 결과', () => {
  test('빈 선택 칸은 빈 문자열, 없는 선택 묶음은 키가 없다', () => {
    const r = validateWorld({ format: 'segye.world/1', name: '안개', lang: 'ko', npcs: [{ id: 'mia', name: '미아', age: 25, persona: '등대지기' }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.world).toEqual({
      format: 'segye.world/1', name: '안개', tagline: '', lang: 'ko', lore: '',
      npcs: [{ id: 'mia', name: '미아', age: 25, persona: '등대지기', speech: '' }], episodes: [],
    });
    expect(r.bytes).toBe(new TextEncoder().encode(JSON.stringify(r.world)).length);
  });

  test('글을 CRLF→LF·NFC·trim 으로 바꾼다', () => {
    const r = validateWorld(edit(baseWorld(), w => { w.name = ' 비\r\n책방 '; w.npcs[0]!.persona = 'é'; }));
    expect(r.ok && r.world.name).toBe('비\n책방');
    expect(r.ok && r.world.npcs[0]!.persona).toBe('é');
  });

  test('기본 칸을 다 채운 세계는 값을 그대로 돌려준다', () => {
    const input = fullBaseWorld();
    const r = validateWorld(input);
    expect(r.ok && r.world).toEqual(input);
  });

  test('단계 없는 에피소드 목표는 steps 키가 없다', () => {
    const r = validateWorld(edit(baseWorld(), w => { w.episodes[0]!.goal = { t: '책을 빌린다', turns: 10 }; }));
    expect(r.ok && r.world.episodes[0]!.goal).toEqual({ t: '책을 빌린다', turns: 10 });
  });

  test('base 가 null 이면 빼고, 들어오면 둔다', () => {
    const none = validateWorld(edit(baseWorld(), w => { loose(w).base = null; }));
    expect(none.ok && 'base' in none.world).toBe(false);
    const neon = validateWorld(edit(baseWorld(), w => { w.base = 'neon'; }));
    expect(neon.ok && neon.world.base).toBe('neon');
  });

  test('입력 객체를 바꾸지 않는다', () => {
    const input = edit(baseWorld(), w => { w.name = ' 공백 '; });
    validateWorld(input);
    expect(input.name).toBe(' 공백 ');
  });
});

describe('크기와 오류 수', () => {
  test('32KB 경계: 1바이트 넘으면 too_large, 딱 맞으면 크기로는 거절하지 않는다', () => {
    const w = baseWorld();
    const room = WORLD_MAX_BYTES - new TextEncoder().encode(JSON.stringify(w)).length;
    const codes = (r: ReturnType<typeof validateWorld>): string[] => r.ok ? [] : r.errors.map(e => e.code);
    // lore 는 4,000자 상한이 있어 크기를 채우는 칸으로 모르는 칸(unknown_field)을 쓴다.
    loose(w).filler = 'a'.repeat(room - '"filler":"",'.length + 1);
    expect(codes(validateWorld(w))).toEqual(['too_large']);
    loose(w).filler = 'a'.repeat(room - '"filler":"",'.length);
    expect(codes(validateWorld(w))).toEqual(['unknown_field']);
  });

  test('오류는 30개까지만 돌려준다', () => {
    const w = baseWorld();
    for (let i = 0; i < 40; i += 1) loose(w)[`extra${i}`] = i;
    const r = validateWorld(w);
    expect(r.ok ? 0 : r.errors.length).toBe(30);
  });

  test('오류마다 사람이 읽는 메시지가 있다', () => {
    const r = validateWorld(edit(baseWorld(), w => { w.npcs[0]!.age = 15; }));
    expect(r.ok ? [] : r.errors).toEqual([{ path: 'npcs[0].age', code: 'bad_age', message: expect.any(String) }]);
    expect(r.ok ? '' : r.errors[0]!.message.length).toBeGreaterThan(0);
  });
});

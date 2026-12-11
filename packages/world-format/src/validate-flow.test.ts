import { describe, expect, test } from 'vitest';
import { FLOW_CASES } from './fixtures/cases.ts';
import { errorKeys, expectedKeys } from './fixtures/run.ts';
import { baseWorld, edit, flowWorld } from './fixtures/worlds.ts';
import { validateWorld } from './validate.ts';

describe('validateWorld 흐름 칸', () => {
  test.each(FLOW_CASES.map(c => [c.name, c] as const))('%s', (_name, c) => {
    expect(errorKeys(validateWorld(c.input))).toEqual(expectedKeys(c));
  });
});

describe('흐름 칸 정규화', () => {
  test('흐름 칸을 다 쓴 세계는 값을 그대로 돌려준다', () => {
    const input = flowWorld();
    const r = validateWorld(input);
    expect(r.ok && r.world).toEqual(input);
  });

  test('숫자 상태는 min·max 기본값 0·100 을 채운다', () => {
    const r = validateWorld(edit(baseWorld(), w => { w.states = [{ id: 'coin', name: '엽전', target: 'player', kind: 'number', init: 3 }]; }));
    expect(r.ok && r.world.states).toEqual([{ id: 'coin', name: '엽전', target: 'player', kind: 'number', min: 0, max: 100, init: 3 }]);
  });

  test('세 에피소드 순환도 잡는다', () => {
    const r = validateWorld(edit(baseWorld(), w => {
      w.episodes = ['a1', 'b1', 'c1'].map((id, i, all) => ({
        id, name: id, cast: ['seoha'], premise: '', opening: '시작', requires: { all: [{ ep: all[(i + 1) % 3]! }] },
      }));
    }));
    expect(errorKeys(r)).toEqual(['episodes cycle']);
  });

  test('순환 없는 사슬은 통과한다', () => {
    const r = validateWorld(edit(baseWorld(), w => {
      w.episodes = ['a1', 'b1', 'c1'].map((id, i, all) => ({
        id, name: id, cast: ['seoha'], premise: '', opening: '시작', ...(i > 0 ? { requires: { all: [{ ep: all[i - 1]! }] } } : {}),
      }));
    }));
    expect(r.ok).toBe(true);
  });
});

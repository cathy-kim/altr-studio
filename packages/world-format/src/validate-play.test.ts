import { describe, expect, test } from 'vitest';
import { PLAY_CASES } from './fixtures/cases.ts';
import { errorKeys, expectedKeys } from './fixtures/run.ts';
import { playWorld } from './fixtures/worlds.ts';
import { validateWorld } from './validate.ts';

describe('validateWorld 플레이어 칸', () => {
  test.each(PLAY_CASES.map(c => [c.name, c] as const))('%s', (_name, c) => {
    expect(errorKeys(validateWorld(c.input))).toEqual(expectedKeys(c));
  });

  test('플레이어 칸을 다 쓴 세계는 값을 그대로 돌려준다', () => {
    const input = playWorld();
    const r = validateWorld(input);
    expect(r.ok && r.world).toEqual(input);
  });
});

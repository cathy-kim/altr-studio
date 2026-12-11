import { describe, expect, test } from 'vitest';
import { KEY_CASES } from './fixtures/cases.ts';
import { errorKeys, expectedKeys } from './fixtures/run.ts';
import { baseWorld, edit, episode, flowWorld, keyedWorld } from './fixtures/worlds.ts';
import { assignEngineKeys, withEngineKeys } from './keys.ts';
import { validateWorld } from './validate.ts';

describe('validateWorld(w, {prev}) 키 고정', () => {
  test.each(KEY_CASES.map(c => [c.name, c] as const))('%s', (_name, c) => {
    expect(errorKeys(validateWorld(c.input, c.prev === undefined ? {} : { prev: c.prev }))).toEqual(expectedKeys(c));
  });
});

describe('assignEngineKeys', () => {
  test('표가 없으면 순서대로 e0·n0 부터 준다', () => {
    expect(assignEngineKeys(baseWorld())).toEqual({ ep: { rain: 'e0' }, npc: { seoha: 'n0', dojin: 'n1' } });
  });

  test('저장된 표를 지키고 새 것은 가장 큰 번호 다음을 받는다', () => {
    const next = edit(keyedWorld(), w => { w.episodes.pop(); w.episodes.push(episode('mist', ['seoha'])); delete w.flow; });
    const keys = assignEngineKeys(next, keyedWorld());
    expect(keys.ep).toEqual({ rain: 'e0', fog: 'e1', mist: 'e2' });
    expect(validateWorld({ ...next, flow: { keys } }, { prev: keyedWorld() }).ok).toBe(true);
  });

  test('보낸 표와 저장된 표를 합친다', () => {
    const next = edit(keyedWorld(), w => { w.npcs.push({ id: 'mia', name: '미아', age: 22, persona: '책 배달꾼', speech: '' }); });
    expect(assignEngineKeys(next, keyedWorld()).npc).toEqual({ seoha: 'n0', dojin: 'n1', mia: 'n2' });
  });
});

describe('withEngineKeys(저장 직전 키 표 채우기)', () => {
  test('흐름 칸도 저장된 표도 없으면 문서를 그대로 둔다', () => {
    const doc = baseWorld();
    expect(withEngineKeys(doc)).toBe(doc);
  });

  test('흐름 칸이 있으면 표를 채운다', () => {
    const doc = edit(flowWorld(), w => { delete w.flow!.keys; });
    expect(withEngineKeys(doc).flow?.keys).toEqual({ ep: { rain: 'e0', again: 'e1' }, npc: { seoha: 'n0', dojin: 'n1' } });
  });

  test('흐름 칸이 없어도 저장된 표가 있으면 그 표를 지켜 채운다', () => {
    const doc = edit(baseWorld(), w => { w.episodes.push(episode('mist', ['seoha'])); });
    const filled = withEngineKeys(doc, keyedWorld());
    expect(filled.flow?.keys?.ep).toEqual({ rain: 'e0', fog: 'e1', mist: 'e2' });
    expect(validateWorld(filled, { prev: keyedWorld() }).ok).toBe(true);
  });

  test('flow 가 객체가 아니면 손대지 않아 검사기가 거절하게 한다', () => {
    const doc = { ...baseWorld(), flow: 'x' };
    expect(withEngineKeys(doc, keyedWorld())).toBe(doc);
  });
});

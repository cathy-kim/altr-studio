import { describe, expect, test } from 'vitest';
import { CharacterSchema, StorySchema } from '@brnd-corp/altr-pack';

const character = {
  id: 'seoha', name: '서하', persona: '책방 주인', speech: '존댓말', greeting: '어서 오세요.',
};
const story = {
  episodes: [{ id: 'e1', title: '첫날', goal: '만나기', advanceWhen: '인사를 나눈다' }],
};

describe('CharacterSchema 기억 필드', () => {
  test('anchors·arcs 가 없으면 예전과 같이 통과하고 필드는 비어 있다', () => {
    const r = CharacterSchema.safeParse(character);
    expect(r.success).toBe(true);
    expect(r.success && r.data.anchors).toBeUndefined();
    expect(r.success && r.data.arcs).toBeUndefined();
    expect(r.success && Object.keys(r.data).sort()).toEqual(
      ['examples', 'greeting', 'id', 'name', 'persona', 'speech'],
    );
  });
  test('anchors 는 비지 않은 문자열 목록이다', () => {
    const r = CharacterSchema.safeParse({ ...character, anchors: ['서하는 고양이를 키운다'] });
    expect(r.success && r.data.anchors).toEqual(['서하는 고양이를 키운다']);
    expect(CharacterSchema.safeParse({ ...character, anchors: [''] }).success).toBe(false);
  });
  test('arcs 는 관계 변수 임계와 제작자 문구를 가진다', () => {
    const arcs = [{ id: 'open-up', var: 'trust', min: 50, text: '서하가 속내를 조금 꺼낸다' }];
    const r = CharacterSchema.safeParse({ ...character, arcs });
    expect(r.success && r.data.arcs).toEqual(arcs);
    expect(CharacterSchema.safeParse({ ...character, arcs: [{ id: 'x', var: 'trust', min: 1 }] }).success).toBe(false);
    expect(CharacterSchema.safeParse({ ...character, arcs: [{ id: 'x', var: 'trust', text: 't' }] }).success).toBe(false);
    expect(CharacterSchema.safeParse({ ...character, arcs: [{ id: 'x', var: 'trust', min: 5, max: 1, text: 't' }] }).success).toBe(false);
  });
});

describe('StorySchema 다인물 필드', () => {
  test('새 필드가 없는 스토리는 예전과 같이 통과하고 필드는 비어 있다', () => {
    const r = StorySchema.safeParse(story);
    expect(r.success).toBe(true);
    expect(r.success && Object.keys(r.data).sort()).toEqual(['episodes', 'variables']);
  });
  test('relations 는 인물→user 와 인물↔인물을 같은 형식으로 받는다', () => {
    const relations = [
      { id: 'trust', label: '신뢰', from: 'seoha', to: 'user', initial: 0, min: 0, max: 100, maxStep: 10 },
      { id: 'rivalry', label: '경쟁심', from: 'minjun', to: 'seoha', initial: 20, min: -50, max: 50, maxStep: 5 },
    ];
    const r = StorySchema.safeParse({ ...story, relations });
    expect(r.success && r.data.relations).toEqual(relations);
  });
  test('relations 의 범위·maxStep 이 어긋나면 거절한다', () => {
    const base = { id: 'trust', label: '신뢰', from: 'seoha', to: 'user', initial: 0, min: 0, max: 100, maxStep: 10 };
    expect(StorySchema.safeParse({ ...story, relations: [{ ...base, min: 10, max: 0 }] }).success).toBe(false);
    expect(StorySchema.safeParse({ ...story, relations: [{ ...base, initial: 200 }] }).success).toBe(false);
    expect(StorySchema.safeParse({ ...story, relations: [{ ...base, maxStep: 0 }] }).success).toBe(false);
    expect(StorySchema.safeParse({ ...story, relations: [{ ...base, from: 'user' }] }).success).toBe(false);
  });
  test('bonds·scenes·flags 를 받는다', () => {
    const bonds = [{ a: 'seoha', b: 'minjun', label: '소꿉친구' }];
    const scenes = [
      { id: 'shop', title: '책방', header: '비 오는 저녁, 책방 안', cast: ['seoha', 'minjun'], next: ['pier'] },
      { id: 'pier', title: '부두', header: '안개 낀 부두', cast: ['seoha'] },
    ];
    const flags = ['met-minjun', 'found-letter'];
    const r = StorySchema.safeParse({ ...story, bonds, scenes, flags });
    expect(r.success).toBe(true);
    expect(r.success && r.data.bonds).toEqual(bonds);
    expect(r.success && r.data.scenes).toEqual(scenes);
    expect(r.success && r.data.flags).toEqual(flags);
  });
  test('cast 가 빈 장면과 빈 플래그 id 는 거절한다', () => {
    expect(StorySchema.safeParse({ ...story, scenes: [{ id: 's', title: 't', header: 'h', cast: [] }] }).success).toBe(false);
    expect(StorySchema.safeParse({ ...story, flags: [''] }).success).toBe(false);
  });
});

import { describe, expect, test } from 'vitest';
import { CharacterSchema, StorySchema } from '@brnd-corp/altr-pack';

const episodes = [{ id: 'free', title: '자유 대화', goal: '세계를 둘러본다', advanceWhen: '끝나지 않는다' }];
const character = { id: 'rowan', name: '로완', persona: '검사', speech: '짧게', greeting: '*고개를 든다.*' };

describe('세계관 묶음 필드', () => {
  test('세력과 장소는 구성원 인물 id 를 담을 수 있고, 없어도 그대로 읽힌다', () => {
    const story = StorySchema.parse({
      episodes,
      factions: [{ id: 'thornwell', name: '손웰 가문', members: ['rowan', 'pell'] }, { id: 'harang', name: '하랑 가문' }],
      places: [{ id: 'bay', name: '유리 만', x: 80, y: 10, members: ['mira'] }],
    });
    expect(story.factions?.[0]?.members).toEqual(['rowan', 'pell']);
    expect(story.factions?.[1]?.members).toBeUndefined();
    expect(story.places?.[0]?.members).toEqual(['mira']);
  });

  test('구성원 id 가 겹치거나 인물 id 형식이 아니면 받지 않는다', () => {
    expect(StorySchema.safeParse({ episodes, factions: [{ id: 'f', name: 'F', members: ['a', 'a'] }] }).success).toBe(false);
    expect(StorySchema.safeParse({ episodes, places: [{ id: 'p', name: 'P', x: 1, y: 1, members: ['Not An Id'] }] }).success).toBe(false);
  });

  test('인물 tags 는 선택이고 빈 글은 받지 않는다', () => {
    expect(CharacterSchema.parse(character).tags).toBeUndefined();
    expect(CharacterSchema.parse({ ...character, tags: ['바닷가 마을'] }).tags).toEqual(['바닷가 마을']);
    expect(CharacterSchema.safeParse({ ...character, tags: [' '] }).success).toBe(false);
  });
});

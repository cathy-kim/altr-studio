import { describe, expect, test } from 'vitest';
import { ItemSchema } from './schema.ts';

describe('ItemSchema.rarity', () => {
  test('없어도 되고 0~3 정수만 받는다', () => {
    expect(ItemSchema.safeParse({ id: 'rose', name: '장미' }).success).toBe(true);
    for (const rarity of [0, 1, 2, 3]) {
      expect(ItemSchema.parse({ id: 'rose', name: '장미', rarity }).rarity).toBe(rarity);
    }
    for (const rarity of [-1, 4, 1.5, '2']) {
      expect(ItemSchema.safeParse({ id: 'rose', name: '장미', rarity }).success).toBe(false);
    }
  });
});

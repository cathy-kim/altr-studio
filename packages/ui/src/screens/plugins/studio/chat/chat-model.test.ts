import { setLocale } from '@opencharacter/core/locale';
import { afterEach, expect, test } from 'vitest';
import { allApplied, compactTokens, dropMentionQuery, formatDuration, formatEnded, matchCommands, matchMentions, slashCommands, usagePercent } from './chat-model.ts';

afterEach(() => { setLocale('ko'); });

test('slash commands filter by prefix and carry the context percent', () => {
  setLocale('en');
  const all = slashCommands({ used: 76_000, limit: 200_000 });
  expect(all.map(c => c.cmd)).toEqual(['/plan', '/compact', '/later', '/publish']);
  expect(all[1]?.desc).toContain('38');
  expect(matchCommands(all, '').length).toBe(4);
  expect(matchCommands(all, 'p').map(c => c.cmd)).toEqual(['/plan', '/publish']);
  expect(matchCommands(all, 'zz')).toEqual([]);
});

test('mentions match anywhere, case-insensitive, and the trailing @word is dropped on pick', () => {
  expect(matchMentions(['Hero', 'Episode 1', 'Episode 2'], 'epi')).toEqual(['Episode 1', 'Episode 2']);
  expect(matchMentions(['Hero'], '')).toEqual(['Hero']);
  expect(dropMentionQuery('fix this @Her')).toBe('fix this ');
  expect(dropMentionQuery('@')).toBe('');
  expect(dropMentionQuery('mail a@b')).toBe('mail a@b');
});

test('durations, end times, usage and change state', () => {
  setLocale('en');
  expect(formatDuration(8)).not.toBe(formatDuration(72));
  expect(formatDuration(72)).toContain('12');
  expect(formatEnded(1_000, 30_000)).toBe(formatEnded(5_000, 40_000));
  expect(usagePercent()).toBe(0);
  expect(usagePercent({ used: 50, limit: 200 })).toBe(25);
  expect(compactTokens(76_400)).toBe('76K');
  expect(compactTokens(900)).toBe('900');
  const c = { path: 'a', before: 'x', after: 'y', applied: true };
  expect(allApplied([c])).toBe(true);
  expect(allApplied([c, { ...c, applied: false }])).toBe(false);
});

test('/later stays listed but off, and usage without provider tokens is estimated from the conversation length', async () => {
  const { estimateUsage, CONTEXT_LIMIT } = await import('./chat-model.ts');
  const later = slashCommands().find(c => c.cmd === '/later');
  expect(later?.disabled).toBe(true);
  expect(slashCommands().filter(c => c.disabled).map(c => c.cmd)).toEqual(['/later']);
  expect(estimateUsage([{ input: ['abcd'], answer: 'efgh' }, { input: ['ij'] }])).toEqual({ used: 3, limit: CONTEXT_LIMIT, estimated: true });
  expect(estimateUsage([])).toMatchObject({ used: 0 });
});

import { expect, test, vi } from 'vitest';
import type { PluginApi } from '@opencharacter/core/studio';
import { protectStudioPacks, STUDIO_READ_ONLY } from './studio-pack-access.ts';
import { createPluginClient } from '../plugin-wire.ts';

const emptySummary = { grossKrw: 0, earnedMilliwon: 0, newReviews: 0, works: [],
  payout: { status: 'empty' as const, amountKrw: 0, carryMilliwon: 0, scheduledFor: '', bankLabel: null, accountLast4: null, withholdingBps: null } };

function studio(authorSummary: NonNullable<PluginApi['authorSummary']>) {
  const { pluginApi } = createPluginClient(async () => undefined, () => () => {});
  const editor = { create: vi.fn(), fill: vi.fn(async () => undefined), assets: vi.fn(async () => []), save: vi.fn(), bundle: vi.fn() };
  return protectStudioPacks({ ...pluginApi, editor, authorSummary }, async id =>
    id === 'draft' ? null : { pluginId: id, owned: false, price: { mode: 'credit' } });
}

test('작가 확인 없이 고칠 수 있는 초안은 editable 이다', async () => {
  const summary = vi.fn(async () => emptySummary);
  await expect(studio(summary).editor!.access!('draft')).resolves.toEqual({ editable: true });
  expect(summary).not.toHaveBeenCalled();
});

test('판매 중인 작품은 작가로 확인되면 editable 이다', async () => {
  const summary = vi.fn(async () => ({ ...emptySummary, works: [{ id: 'paid', title: '작품', adult: false,
    purchaseCount: 0, creditTurns: 0, rating: null, earnedMilliwon: 0 }] }));
  await expect(studio(summary).editor!.access!('paid')).resolves.toEqual({ editable: true });
});

test('작가가 아니거나 마켓 서버가 없으면 읽기 전용 안내를 돌려주고 저장은 여전히 막는다', async () => {
  const notAuthor = studio(vi.fn(async () => emptySummary));
  await expect(notAuthor.editor!.access!('paid')).resolves.toEqual({ editable: false, reason: STUDIO_READ_ONLY });
  const offline = studio(vi.fn(async () => { throw new Error('로컬 마켓 서버 연결을 설정하세요'); }));
  await expect(offline.editor!.access!('paid')).resolves.toEqual({ editable: false, reason: STUDIO_READ_ONLY });
  await expect(offline.editor!.save('paid', { section: 'cover', previous: '', value: 'a.png' })).rejects.toThrow('로컬 마켓 서버');
  // 빈 틀을 초안으로 채우는 일도 고치기라 같은 검사를 거친다.
  await expect(offline.editor!.fill!('paid', { name: 'x', kind: 'character', genre: 'chat', role: 'x', persona: 'x', lore: '' })).rejects.toThrow('로컬 마켓 서버');
  await expect(offline.editor!.fill!('draft', { name: 'x', kind: 'character', genre: 'chat', role: 'x', persona: 'x', lore: '' })).resolves.toBeUndefined();
});

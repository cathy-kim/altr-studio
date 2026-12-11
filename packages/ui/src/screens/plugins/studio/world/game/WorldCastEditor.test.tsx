import { fireEvent, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { setLocale } from '../../../../../i18n/index.ts';
import { EditorHarness } from './editor-harness.tsx';
import { chooseTier, createWorldGame, type WorldGameState } from './game-model.ts';
import { WorldCastEditor } from './WorldCastEditor.tsx';

const mira = { id: 'mira', name: '미라', age: 24, persona: '서점 주인.', speech: '천천히 말한다.' };
const base = { format: 'segye.world/1', name: '등불 거리', lang: 'ko', npcs: [mira], episodes: [] };

let latest: WorldGameState;
function renderCast(doc: object = base, tier: 'teen' | 'general' = 'teen') {
  latest = chooseTier(createWorldGame(doc), tier);
  render(<EditorHarness initial={latest} editor={WorldCastEditor} onState={next => { latest = next; }} />);
}

beforeEach(() => { setLocale('ko'); });

test('인물 기본 칸(이름·나이·소개·말투)을 고친다', () => {
  renderCast();
  const npc = screen.getByRole('region', { name: '인물 1' });
  fireEvent.change(within(npc).getByLabelText('나이'), { target: { value: '31' } });
  expect(latest.doc.npcs[0]!.age).toBe(31);
  fireEvent.change(within(npc).getByLabelText('말투'), { target: { value: '짧게 끊어 말한다.' } });
  expect(latest.doc.npcs[0]!.speech).toBe('짧게 끊어 말한다.');
});

test('일반 등급에서 19세 미만 나이는 그 칸에 오류로 보인다', () => {
  renderCast(base, 'general');
  const age = within(screen.getByRole('region', { name: '인물 1' })).getByLabelText('나이');
  fireEvent.change(age, { target: { value: '18' } });
  expect(age).toHaveAttribute('aria-invalid', 'true');
  expect(latest.exportDisabled).toBe(true);
});

test('떠나기 칸: 상처 주는 말은 줄마다, 비우면 leave 묶음을 지운다', () => {
  renderCast();
  const npc = screen.getByRole('region', { name: '인물 1' });
  fireEvent.change(within(npc).getByLabelText('상처 주는 말'), { target: { value: '바보\n싫어' } });
  expect(latest.doc.npcs[0]!.leave).toEqual({ hurt: ['바보', '싫어'] });
  fireEvent.change(within(npc).getByLabelText('상처 주는 말'), { target: { value: '' } });
  expect('leave' in latest.doc.npcs[0]!).toBe(false);
});

test('결말별 변화·관계 단계·기억·선행 조건을 더한다', async () => {
  renderCast();
  const npc = screen.getByRole('region', { name: '인물 1' });
  await userEvent.click(within(npc).getByRole('button', { name: '추가: 결말별 변화' }));
  await userEvent.click(within(npc).getByRole('button', { name: '추가: 관계 단계' }));
  await userEvent.click(within(npc).getByRole('button', { name: '추가: 기억' }));
  await userEvent.click(within(within(npc).getByRole('region', { name: '선행 조건' })).getByRole('button', { name: '추가: 먼저 끝낼 에피소드' }));
  const now = latest.doc.npcs[0]!;
  expect(now.arc).toHaveLength(1);
  expect(now.stages).toHaveLength(1);
  expect(now.memories).toHaveLength(1);
  expect(now.requires?.all).toHaveLength(1);
});

test('인물을 더하고 지운다(인물 목록 키는 남긴다)', async () => {
  renderCast();
  await userEvent.click(screen.getByRole('button', { name: '추가: 인물' }));
  expect(latest.doc.npcs).toHaveLength(2);
  await userEvent.click(screen.getByRole('button', { name: '삭제: 인물 2' }));
  await userEvent.click(screen.getByRole('button', { name: '삭제: 인물 1' }));
  expect(latest.doc.npcs).toEqual([]);
  expect(latest.errors.some(e => e.path === 'npcs' && e.code === 'count')).toBe(true);
});

test('행동과 하늘 칸을 고친다', async () => {
  renderCast();
  await userEvent.click(screen.getByRole('button', { name: '추가: 행동' }));
  expect(latest.doc.acts).toEqual([{ kind: 'kiss', label: '', desc: '' }]);
  fireEvent.change(screen.getByLabelText('하루 길이(분)'), { target: { value: '60' } });
  expect(latest.doc.sky).toEqual({ dayMinutes: 60 });
  fireEvent.change(screen.getByLabelText('고정 시각(HH:MM)'), { target: { value: '25:00' } });
  expect(screen.getByLabelText('고정 시각(HH:MM)')).toHaveAttribute('aria-invalid', 'true');
});

test('인물 목표(글·달성 호감)를 쓴다', () => {
  renderCast();
  const goal = within(screen.getByRole('region', { name: '인물 1' })).getByRole('region', { name: '목표' });
  fireEvent.change(within(goal).getByLabelText('목표 글'), { target: { value: '서점을 지킨다' } });
  fireEvent.change(within(goal).getByLabelText('달성 호감'), { target: { value: '60' } });
  expect(latest.doc.npcs[0]!.goal).toEqual({ t: '서점을 지킨다', at: 60 });
  expect(latest.errors).toEqual([]);
});

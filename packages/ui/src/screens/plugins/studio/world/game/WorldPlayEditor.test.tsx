import { fireEvent, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { setLocale } from '../../../../../i18n/index.ts';
import { EditorHarness } from './editor-harness.tsx';
import { chooseTier, createWorldGame, type WorldGameState } from './game-model.ts';
import { WorldPlayEditor } from './WorldPlayEditor.tsx';

const mira = { id: 'mira', name: '미라', age: 24, persona: '서점 주인.', speech: '천천히 말한다.' };
const episode = { id: 'first', name: '첫 만남', cast: ['mira'], premise: '비 오는 밤.', opening: '문이 열린다.' };
const base = { format: 'segye.world/1', name: '등불 거리', lang: 'ko', npcs: [mira], episodes: [episode] };

let latest: WorldGameState;
function renderPlay(doc: object = base) {
  latest = chooseTier(createWorldGame(doc), 'teen');
  render(<EditorHarness initial={latest} editor={WorldPlayEditor} onState={next => { latest = next; }} />);
}

beforeEach(() => { setLocale('ko'); });

test('플레이어 역할을 더하고 고른 역할 목록과 시작 역할을 정한다', async () => {
  renderPlay();
  await userEvent.click(screen.getByRole('button', { name: '추가: 플레이어 역할' }));
  const role = screen.getByRole('region', { name: '플레이어 역할 1' });
  fireEvent.change(within(role).getByLabelText('id'), { target: { value: 'guest' } });
  fireEvent.change(within(role).getByLabelText('이름'), { target: { value: '손님' } });
  fireEvent.change(within(role).getByLabelText('소개'), { target: { value: '처음 온 손님.' } });
  fireEvent.change(screen.getByLabelText('고를 수 있는 역할 id'), { target: { value: 'guest, owner' } });
  expect(latest.doc.play?.pick).toEqual(['guest', 'owner']);
  expect(latest.errors.some(e => e.path.startsWith('play.pick'))).toBe(true);
  fireEvent.change(screen.getByLabelText('고를 수 있는 역할 id'), { target: { value: 'guest' } });
  fireEvent.change(screen.getByLabelText('시작 역할'), { target: { value: 'guest' } });
  expect(latest.doc.play).toEqual({ pick: ['guest'], start: 'guest' });
  expect(latest.errors).toEqual([]);
});

test('쉼표를 친 그대로 남아 다음 id 를 이어 쓸 수 있다', () => {
  renderPlay();
  const pick = screen.getByLabelText('고를 수 있는 역할 id');
  fireEvent.change(pick, { target: { value: 'guest,' } });
  expect(pick).toHaveValue('guest,');
  expect(latest.doc.play?.pick).toEqual(['guest']);
});

test('플레이어 칸: 고르기 종류면 값 목록 칸이 보이고 꼭 채우기를 켠다', async () => {
  renderPlay();
  await userEvent.click(screen.getByRole('button', { name: '추가: 플레이어 칸' }));
  const field = screen.getByRole('region', { name: '플레이어 칸 1' });
  expect(within(field).queryByLabelText('고를 수 있는 값')).toBeNull();
  await userEvent.click(within(field).getByRole('button', { name: /종류/ }));
  await userEvent.click(screen.getByRole('menuitemradio', { name: /^고르기/ }));
  expect(latest.doc.persona?.[0]?.kind).toBe('enum');
  fireEvent.change(within(field).getByLabelText('고를 수 있는 값'), { target: { value: '학생, 직장인' } });
  expect(latest.doc.persona?.[0]?.values).toEqual(['학생', '직장인']);
  await userEvent.click(within(field).getByRole('switch', { name: '꼭 채우기' }));
  expect(latest.doc.persona?.[0]?.required).toBe(true);
});

test('에피소드마다 시작할 때 물을 플레이어 칸 id 를 쉼표로 고르고 없는 id 는 그 칸 오류로 보인다', () => {
  renderPlay({ ...base, persona: [{ id: 'nickname', label: '별명', kind: 'text', visibility: 'all' }] });
  const ep = screen.getByRole('region', { name: '첫 만남' });
  const ask = within(ep).getByLabelText('시작할 때 물을 플레이어 칸 id');
  fireEvent.change(ask, { target: { value: 'nickname, job' } });
  expect(latest.doc.episodes[0]!.ask).toEqual(['nickname', 'job']);
  expect(latest.errors.map(e => [e.path, e.code])).toEqual([['episodes[0].ask[1]', 'bad_ref']]);
  expect(ask).toHaveAttribute('aria-invalid', 'true');
  fireEvent.change(ask, { target: { value: 'nickname' } });
  expect(latest.errors).toEqual([]);
});

test('플레이어 칸을 enum·npcs 에서 text·all 로 바꾸면 값 목록·보는 인물 칸을 지운다', async () => {
  renderPlay({ ...base, persona: [{ id: 'job', label: '직업', kind: 'enum', values: ['학생', '직장인'], visibility: 'npcs', npcs: ['mira'] }] });
  const field = screen.getByRole('region', { name: '플레이어 칸 1' });
  await userEvent.click(within(field).getByRole('button', { name: /^종류/ }));
  await userEvent.click(screen.getByRole('menuitemradio', { name: /^글/ }));
  await userEvent.click(within(field).getByRole('button', { name: /누가 보나/ }));
  await userEvent.click(screen.getByRole('menuitemradio', { name: /^모두/ }));
  expect(latest.doc.persona![0]).toEqual({ id: 'job', label: '직업', kind: 'text', visibility: 'all' });
  expect(latest.errors).toEqual([]);
});

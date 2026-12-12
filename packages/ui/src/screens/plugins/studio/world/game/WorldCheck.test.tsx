import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { setLocale } from '../../../../../i18n/index.ts';
import { chooseTier, createWorldGame, editWorld, type WorldGameState } from './game-model.ts';
import { WorldCheck } from './WorldCheck.tsx';

const mira = { id: 'mira', name: '미라', age: 24, persona: '서점 주인.', speech: '천천히 말한다.' };
const base = { format: 'segye.world/1', name: '등불 거리', lang: 'ko', npcs: [mira], episodes: [] };

function renderCheck(state: WorldGameState, onExport = vi.fn()) {
  const onChange = vi.fn();
  const onJump = vi.fn();
  render(<WorldCheck state={state} onChange={onChange} onJump={onJump} onExport={onExport} />);
  return { onChange, onJump, onExport };
}

beforeEach(() => { setLocale('ko'); });

test('등급을 고르지 않으면 내보내기 버튼이 막히고 그 까닭을 알린다', () => {
  renderCheck(createWorldGame(base));
  expect(screen.getByRole('button', { name: 'world.json 내보내기' })).toBeDisabled();
  expect(screen.getByText('이용 등급을 고르면 내보낼 수 있어요.')).toBeInTheDocument();
  expect(screen.getByRole('radiogroup', { name: '이용 등급' })).toHaveAttribute('aria-invalid', 'true');
});

test('등급 셋(청소년·일반·성인) 가운데 하나를 고르면 그 등급으로 다시 검사한 상태를 넘긴다', async () => {
  const { onChange } = renderCheck(createWorldGame(base));
  const group = screen.getByRole('radiogroup', { name: '이용 등급' });
  expect(within(group).getAllByRole('radio').map(radio => radio.getAttribute('value'))).toEqual(['teen', 'general', 'adult']);
  await userEvent.click(within(group).getByRole('radio', { name: /일반/ }));
  const next = onChange.mock.calls[0]![0] as WorldGameState;
  expect(next.doc.tier).toBe('general');
  expect(next.exportDisabled).toBe(false);
});

test('오류가 없고 등급을 골랐으면 내보내기를 누를 수 있다', async () => {
  const { onExport } = renderCheck(chooseTier(createWorldGame(base), 'teen'));
  expect(screen.getByText('오류가 없어요.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'world.json 내보내기' }));
  expect(onExport).toHaveBeenCalledTimes(1);
});

test('오류 목록은 칸 경로·코드·문구를 보이고 누르면 그 칸 경로로 옮겨 가게 한다', async () => {
  const state = editWorld(chooseTier(createWorldGame(base), 'teen'), draft => { draft.npcs[0]!.id = 'Bad Id'; });
  const { onJump } = renderCheck(state);
  expect(screen.getByRole('button', { name: 'world.json 내보내기' })).toBeDisabled();
  expect(screen.getByText('오류를 고치면 내보낼 수 있어요.')).toBeInTheDocument();
  const list = screen.getByRole('list', { name: '검사 결과' });
  const item = within(list).getByRole('button', { name: /npcs\[0\]\.id/ });
  expect(item).toHaveTextContent('bad_id');
  expect(item).toHaveTextContent('id 는 영문 소문자로 시작');
  await userEvent.click(item);
  expect(onJump).toHaveBeenCalledWith('npcs[0].id');
});

test('다른 언어에서는 오류 코드 문구를 그 언어로 보인다', () => {
  setLocale('en');
  renderCheck(editWorld(chooseTier(createWorldGame(base), 'teen'), draft => { draft.npcs[0]!.id = 'Bad Id'; }));
  const item = within(screen.getByRole('list')).getByRole('button', { name: /npcs\[0\]\.id/ });
  expect(item.textContent).not.toMatch(/[가-힣]/);
});

test('형식에 없는 칸 오류는 목록에서 바로 지울 수 있다', async () => {
  const { onChange } = renderCheck(chooseTier(createWorldGame({ ...base, extra: 1 }), 'teen'));
  await userEvent.click(screen.getByRole('button', { name: '이 칸 지우기: extra' }));
  const next = onChange.mock.calls[0]![0] as WorldGameState;
  expect('extra' in next.doc).toBe(false);
  expect(next.errors).toEqual([]);
});

test('내보내기 버튼은 첫 번째 클릭 중 두 번째 클릭을 막는다', async () => {
  let resolve!: () => void;
  const slowExport = vi.fn(() => new Promise<void>(r => { resolve = r; }));
  renderCheck(chooseTier(createWorldGame(base), 'teen'), slowExport);
  const btn = screen.getByRole('button', { name: 'world.json 내보내기' });
  await userEvent.click(btn);
  expect(btn).toBeDisabled();
  resolve();
  await vi.waitFor(() => expect(btn).not.toBeDisabled());
  expect(slowExport).toHaveBeenCalledTimes(1);
});

test('문서 전체 오류는 옮겨 갈 칸이 없어 누르는 버튼으로 두지 않는다', () => {
  const big = { ...base, lore: '가'.repeat(3000), npcs: Array.from({ length: 6 }, (_, i) => ({ ...mira, id: `p${i}`, persona: '나'.repeat(1500) })) };
  const state = chooseTier(createWorldGame(big), 'teen');
  expect(state.errors.some(e => e.path === '')).toBe(true);
  renderCheck(state);
  const list = screen.getByRole('list', { name: '검사 결과' });
  expect(within(list).queryByRole('button', { name: /^\// })).toBeNull();
  expect(within(list).getByText('/')).toBeInTheDocument();
});

import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { setLocale } from '../../../../i18n/index.ts';
import { chooseTier, createWorldGame, type WorldGameState } from './game/game-model.ts';
import { WorldPublishBar, type WorldPublishApi } from './WorldPublishBar.tsx';

const mira = { id: 'mira', name: '미라', age: 24, persona: '서점 주인.', speech: '천천히 말한다.' };
const base = { format: 'segye.world/1', name: '등불 거리', lang: 'ko', npcs: [mira], episodes: [] };
const ready = () => chooseTier(createWorldGame(base), 'teen');

function fakeApi(overrides: Partial<WorldPublishApi> = {}, status = { configured: true, signedIn: true }) {
  const api: WorldPublishApi = {
    status: vi.fn(async () => status),
    signIn: vi.fn(async () => ({ ok: true as const })),
    cancelSignIn: vi.fn(async () => ({ ok: true as const })),
    signOut: vi.fn(async () => ({ ok: true as const })),
    preview: vi.fn(async () => ({ ok: true as const })),
    submit: vi.fn(async () => ({ ok: true as const, submission: { id: 5, name: '등불 거리', status: 'approved' as const } })),
    submissions: vi.fn(async () => ({ ok: true as const, submissions: [] })),
    unpublish: vi.fn(async () => ({ ok: true as const, submission: { id: 5, name: '등불 거리', status: 'rejected' as const, reviewReason: 'withdrawn' } })),
    ...overrides,
  };
  return api;
}

function renderBar(api: WorldPublishApi, state: WorldGameState = ready(), onJump = vi.fn()) {
  render(<WorldPublishBar api={api} workId="work-1" state={state} onJump={onJump} />);
  return { onJump };
}

beforeEach(() => { setLocale('ko'); });

test('World 주소가 설정되지 않았으면 버튼 없이 안내만 한다', async () => {
  renderBar(fakeApi({}, { configured: false, signedIn: false }));
  expect(await screen.findByText(/World 주소가 설정되지 않아/)).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
});

test('로그인 전에는 로그인 버튼만 있고, 누르면 메인에 로그인을 맡긴 뒤 올리기 버튼이 나온다', async () => {
  let signedIn = false;
  const api = fakeApi({ status: vi.fn(async () => ({ configured: true, signedIn })), signIn: vi.fn(async () => { signedIn = true; return { ok: true as const }; }) });
  renderBar(api);
  await userEvent.click(await screen.findByRole('button', { name: 'World 에 로그인' }));
  expect(api.signIn).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole('button', { name: '공개 신청' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '시험 플레이' })).toBeEnabled();
});

test('등급을 고르지 않았으면 공개 신청은 막히고 시험 플레이는 된다', async () => {
  renderBar(fakeApi(), createWorldGame(base));
  expect(await screen.findByRole('button', { name: '공개 신청' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '시험 플레이' })).toBeEnabled();
});

test('공개 신청은 한 번 더 확인한 뒤 검사를 통과한 문서를 보내고 결과 상태를 알린다', async () => {
  const api = fakeApi();
  const state = ready();
  renderBar(api, state);
  await userEvent.click(await screen.findByRole('button', { name: '공개 신청' }));
  expect(api.submit).not.toHaveBeenCalled();
  expect(screen.getByText(/바로 World 에 공개될 수 있어요/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '보내기' }));
  expect(api.submit).toHaveBeenCalledWith(state.world, false);
  expect(await screen.findByText('공개됐어요: 등불 거리')).toBeInTheDocument();
});

test.each([
  ['creator_required', '공개 신청은 Creator 만 할 수 있어요. 시험 플레이는 지금도 할 수 있어요.'],
  ['invite_required', '초대받은 계정만 World 에 연결할 수 있어요.'],
  ['rate_limited', '요청이 많아요. 잠시 뒤 다시 해 주세요.'],
] as const)('%s 는 그 까닭을 문구로 알린다(403·429)', async (code, text) => {
  renderBar(fakeApi({ submit: vi.fn(async () => ({ ok: false as const, code })) }));
  await userEvent.click(await screen.findByRole('button', { name: '공개 신청' }));
  await userEvent.click(screen.getByRole('button', { name: '보내기' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
});

test('login_required(401) 면 다시 로그인하라고 알리고 로그인 버튼으로 돌아간다', async () => {
  let signedIn = true;
  const api = fakeApi({
    status: vi.fn(async () => ({ configured: true, signedIn })),
    submit: vi.fn(async () => { signedIn = false; return { ok: false as const, code: 'login_required' as const }; }),
  });
  renderBar(api);
  await userEvent.click(await screen.findByRole('button', { name: '공개 신청' }));
  await userEvent.click(screen.getByRole('button', { name: '보내기' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('World 로그인이 끝났어요. 다시 로그인해 주세요.');
  expect(await screen.findByRole('button', { name: 'World 에 로그인' })).toBeInTheDocument();
});

test('응답을 확인하지 못했으면(unconfirmed) 내 제출을 보여 주고, 사용자가 고를 때만 다시 보낸다', async () => {
  const api = fakeApi({
    submit: vi.fn(async () => ({ ok: false as const, code: 'unconfirmed' as const })),
    submissions: vi.fn(async () => ({ ok: true as const, submissions: [{ id: 3, name: '등불 거리', status: 'pending' as const }] })),
  });
  renderBar(api);
  await userEvent.click(await screen.findByRole('button', { name: '공개 신청' }));
  await userEvent.click(screen.getByRole('button', { name: '보내기' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('들어갔는지 확인하지 못했어요');
  expect(api.submit).toHaveBeenCalledTimes(1);
  expect(await screen.findByText(/검수를 기다리고 있어요/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '그래도 다시 보내기' }));
  expect(api.submit).toHaveBeenLastCalledWith(expect.anything(), true);
  expect(api.submit).toHaveBeenCalledTimes(2);
});

test('World 검사가 거절하면 칸별 오류를 보여 주고 누르면 그 칸으로 옮겨 간다', async () => {
  const errors = [{ path: 'npcs[0].persona', code: 'too_long', message: '' }];
  const api = fakeApi({ submit: vi.fn(async () => ({ ok: false as const, code: 'invalid_world' as const, errors })) });
  const { onJump } = renderBar(api);
  await userEvent.click(await screen.findByRole('button', { name: '공개 신청' }));
  await userEvent.click(screen.getByRole('button', { name: '보내기' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('World 검사에서 막혔어요');
  await userEvent.click(screen.getByRole('button', { name: /npcs\[0\]\.persona/ }));
  expect(onJump).toHaveBeenCalledWith('npcs[0].persona');
});

test('시험 플레이는 메인에 맡기고, 충돌(conflict)이면 덮어쓸지 물은 뒤 덮어쓴다', async () => {
  const preview = vi.fn(async (_id: string, _world: unknown, overwrite?: boolean) => overwrite ? { ok: true as const } : { ok: false as const, code: 'conflict' as const });
  const api = fakeApi({ preview });
  const state = ready();
  renderBar(api, state);
  await userEvent.click(await screen.findByRole('button', { name: '시험 플레이' }));
  expect(preview).toHaveBeenCalledWith('work-1', state.world, false);
  expect(await screen.findByText(/먼저 고쳤어요/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '덮어쓰기' }));
  expect(preview).toHaveBeenLastCalledWith('work-1', state.world, true);
  expect(await screen.findByText('브라우저에서 시험 플레이를 열었어요.')).toBeInTheDocument();
});

test('내 제출 목록에서 세계를 내린다', async () => {
  let rows = [{ id: 3, name: '등불 거리', status: 'approved' as const }];
  const api = fakeApi({
    submissions: vi.fn(async () => ({ ok: true as const, submissions: rows })),
    unpublish: vi.fn(async () => { rows = []; return { ok: true as const, submission: { id: 3, name: '등불 거리', status: 'rejected' as const } }; }),
  });
  renderBar(api);
  await userEvent.click(await screen.findByRole('button', { name: '내 제출' }));
  await userEvent.click(await screen.findByRole('button', { name: '내리기: 등불 거리' }));
  expect(api.unpublish).toHaveBeenCalledWith(3);
  await waitFor(() => expect(screen.getByText('아직 낸 세계가 없어요.')).toBeInTheDocument());
});

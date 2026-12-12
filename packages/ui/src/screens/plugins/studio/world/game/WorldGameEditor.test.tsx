import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { setLocale } from '../../../../../i18n/index.ts';
import { createWorldGame, type WorldGameState } from './game-model.ts';
import { WorldGameEditor } from './WorldGameEditor.tsx';
import type { WorldPublishApi } from '../WorldPublishBar.tsx';

const mira = { id: 'mira', name: '미라', age: 24, persona: '서점 주인.', speech: '천천히 말한다.' };
const base = { format: 'segye.world/1', name: '등불 거리', lang: 'ko', npcs: [mira], episodes: [] };

beforeEach(() => { setLocale('ko'); });

test('구역 탭으로 세계·흐름·인물·플레이어·등급 편집을 오가고 바뀐 상태를 알린다', async () => {
  const onState = vi.fn();
  render(<WorldGameEditor initial={createWorldGame(base)} onState={onState} />);
  expect(screen.getByLabelText('이름')).toHaveValue('등불 거리');
  await userEvent.click(screen.getByRole('tab', { name: '인물' }));
  expect(screen.getByRole('region', { name: '인물 1' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: /등급·검사/ }));
  await userEvent.click(screen.getByRole('radio', { name: /청소년/ }));
  const last = onState.mock.calls.at(-1)![0] as WorldGameState;
  expect(last.exportDisabled).toBe(false);
});

test('오류를 누르면 그 구역을 열고 그 칸으로 초점을 옮긴다', async () => {
  render(<WorldGameEditor initial={createWorldGame({ ...base, tier: 'general', npcs: [{ ...mira, age: 17 }] })} />);
  await userEvent.click(screen.getByRole('tab', { name: /등급·검사/ }));
  await userEvent.click(screen.getByRole('button', { name: /npcs\[0\]\.age/ }));
  expect(screen.getByRole('tab', { name: /^인물/ })).toHaveAttribute('aria-selected', 'true');
  expect(document.activeElement).toBe(document.getElementById('wg-npcs-0-age'));
});

test('구역 탭에 그 구역의 오류 수를 보인다', () => {
  render(<WorldGameEditor initial={createWorldGame({ ...base, tier: 'teen', name: '' })} />);
  expect(screen.getByRole('tab', { name: /세계/ })).toHaveTextContent('1');
});

test('고르기 칸 오류로 옮겨 가면 감싼 상자가 아니라 안쪽 고르기 버튼에 초점이 간다', async () => {
  render(<WorldGameEditor initial={createWorldGame({ ...base, tier: 'teen', lang: 'xx' })} />);
  await userEvent.click(screen.getByRole('tab', { name: /등급·검사/ }));
  await userEvent.click(screen.getByRole('button', { name: /^lang/ }));
  expect(document.activeElement?.tagName).toBe('BUTTON');
  expect(document.getElementById('wg-lang')!.contains(document.activeElement)).toBe(true);
});

test('구역 탭은 왼쪽·오른쪽 화살표로 옮기고 고른 탭만 Tab 순서에 있다', async () => {
  render(<WorldGameEditor initial={createWorldGame(base)} />);
  const first = screen.getByRole('tab', { name: /^세계/ });
  expect(first).toHaveAttribute('tabindex', '0');
  expect(screen.getByRole('tab', { name: /^흐름/ })).toHaveAttribute('tabindex', '-1');
  first.focus();
  await userEvent.keyboard('{ArrowRight}');
  const flow = screen.getByRole('tab', { name: /^흐름/ });
  expect(flow).toHaveAttribute('aria-selected', 'true');
  expect(document.activeElement).toBe(flow);
  await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
  expect(screen.getByRole('tab', { name: /^등급·검사/ })).toHaveAttribute('aria-selected', 'true');
});

// World 올리기 줄 배치: 검사 칸의 내보내기 아래, 같은 검사 묶음 안. 연결이 없으면 그리지 않는다.
function fakePublish(status: { configured: boolean; signedIn: boolean }): WorldPublishApi {
  return {
    status: vi.fn(async () => status),
    signIn: vi.fn(async () => ({ ok: true as const })),
    cancelSignIn: vi.fn(async () => ({ ok: true as const })),
    signOut: vi.fn(async () => ({ ok: true as const })),
    preview: vi.fn(async () => ({ ok: true as const })),
    submit: vi.fn(async () => ({ ok: true as const, submission: { id: 1, name: '등불 거리', status: 'pending' as const } })),
    submissions: vi.fn(async () => ({ ok: true as const, submissions: [] })),
    unpublish: vi.fn(async () => ({ ok: true as const, submission: { id: 1, name: '등불 거리', status: 'rejected' as const } })),
  };
}
const openCheck = () => userEvent.click(screen.getByRole('tab', { name: /등급·검사/ }));

test('연결이 있으면 검사 칸의 내보내기 아래에 올리기 줄(로그인 전: 로그인 버튼)이 있고, 다른 구역에는 없다', async () => {
  const api = fakePublish({ configured: true, signedIn: false });
  render(<WorldGameEditor initial={createWorldGame(base)} onExport={vi.fn()} publish={{ api, workId: 'work-1' }} />);
  // 검사 칸을 열기 전에는 올리기 줄이 없고 World 연결 상태도 묻지 않는다.
  expect(screen.queryByRole('button', { name: 'World 에 로그인' })).toBeNull();
  expect(api.status).not.toHaveBeenCalled();
  await openCheck();
  await waitFor(() => expect(api.status).toHaveBeenCalledTimes(1));
  const signIn = await screen.findByRole('button', { name: 'World 에 로그인' });
  const exportButton = screen.getByRole('button', { name: 'world.json 내보내기' });
  const check = screen.getByRole('group', { name: '등급·검사' });
  expect(check).toContainElement(signIn);
  expect(exportButton.compareDocumentPosition(signIn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('다른 구역에 갔다 와도 올리기 줄의 진행 상태(로그인 중)가 남고 연결 상태를 다시 묻지 않는다', async () => {
  const api = fakePublish({ configured: true, signedIn: false });
  api.signIn = vi.fn(() => new Promise<never>(() => undefined));
  render(<WorldGameEditor initial={createWorldGame(base)} onExport={vi.fn()} publish={{ api, workId: 'work-1' }} />);
  await openCheck();
  await userEvent.click(await screen.findByRole('button', { name: 'World 에 로그인' }));
  expect(screen.getByText('브라우저에서 로그인을 마쳐 주세요.')).toBeVisible();
  await userEvent.click(screen.getByRole('tab', { name: /^인물/ }));
  expect(screen.queryByRole('button', { name: '취소' })).toBeNull();
  await openCheck();
  expect(screen.getByText('브라우저에서 로그인을 마쳐 주세요.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'World 에 로그인' })).toBeNull();
  expect(api.status).toHaveBeenCalledTimes(1);
});

test('연결이 없으면 검사 칸에 올리기 줄을 그리지 않는다(내보내기만)', async () => {
  render(<WorldGameEditor initial={createWorldGame(base)} onExport={vi.fn()} />);
  await openCheck();
  expect(screen.getByRole('button', { name: 'world.json 내보내기' })).toBeInTheDocument();
  expect(screen.queryByText('World 에 올리기')).toBeNull();
  expect(screen.queryByRole('button', { name: 'World 에 로그인' })).toBeNull();
});

test('World 연결이 꺼진 빌드(off·잘못된 주소)는 올리기 버튼 대신 연결 꺼짐 안내를 두고, 내보내기는 그대로 쓴다', async () => {
  render(<WorldGameEditor initial={createWorldGame({ ...base, tier: 'teen' })} onExport={vi.fn()} publish={{ api: fakePublish({ configured: false, signedIn: false }), workId: 'work-1' }} />);
  await openCheck();
  expect(await screen.findByText(/World 연결이 꺼져 있어/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '공개 신청' })).toBeNull();
  expect(screen.getByRole('button', { name: 'world.json 내보내기' })).toBeEnabled();
});

test('올리기는 내보내기와 같은 규칙으로 막힌다: 등급 미선택이면 공개 신청만, 검사 오류면 시험 플레이까지', async () => {
  const api = fakePublish({ configured: true, signedIn: true });
  render(<WorldGameEditor initial={createWorldGame(base)} onExport={vi.fn()} publish={{ api, workId: 'work-1' }} />);
  await openCheck();
  const submit = await screen.findByRole('button', { name: '공개 신청' });
  const preview = screen.getByRole('button', { name: '시험 플레이' });
  const exportButton = screen.getByRole('button', { name: 'world.json 내보내기' });
  // 등급을 고르기 전: 내보내기·공개 신청은 막히고, 내 초안 시험 플레이는 된다.
  expect(exportButton).toBeDisabled();
  expect(submit).toBeDisabled();
  expect(preview).toBeEnabled();
  // 등급을 고르면 셋 다 열린다. 시험 플레이는 이 작품 id 로 메인에 맡긴다.
  await userEvent.click(screen.getByRole('radio', { name: /청소년/ }));
  expect(exportButton).toBeEnabled();
  expect(submit).toBeEnabled();
  await userEvent.click(preview);
  expect(api.preview).toHaveBeenCalledWith('work-1', expect.objectContaining({ tier: 'teen' }), false);
  // 검사 오류(이름 비움)가 생기면 내보내기·공개 신청·시험 플레이 모두 막힌다.
  await userEvent.click(screen.getByRole('tab', { name: /^세계/ }));
  await userEvent.clear(screen.getByLabelText('이름'));
  await openCheck();
  expect(screen.getByRole('button', { name: 'world.json 내보내기' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '공개 신청' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '시험 플레이' })).toBeDisabled();
});

test('initialSection 이 check 이면 등급·검사 탭이 처음부터 선택된다', () => {
  render(<WorldGameEditor initial={createWorldGame(base)} initialSection="check" />);
  expect(screen.getByRole('tab', { name: /등급·검사/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tab', { name: /^세계/ })).toHaveAttribute('aria-selected', 'false');
});

test('구역 요청(sectionAsk)이 오면 편집기를 새로 그리지 않고 그 구역으로 옮기고 요청을 지운다', () => {
  const shown = vi.fn();
  const { rerender } = render(<WorldGameEditor initial={createWorldGame(base)} />);
  expect(screen.getByRole('tab', { name: /^세계/ })).toHaveAttribute('aria-selected', 'true');
  rerender(<WorldGameEditor initial={createWorldGame(base)} sectionAsk={{ section: 'check', at: 1 }} onSectionShown={shown} />);
  expect(screen.getByRole('tab', { name: /등급·검사/ })).toHaveAttribute('aria-selected', 'true');
  expect(shown).toHaveBeenCalledOnce();
});

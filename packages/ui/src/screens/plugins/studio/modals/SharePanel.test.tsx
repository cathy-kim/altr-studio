import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { SharePanel } from './SharePanel.tsx';

afterEach(() => { setLocale('ko'); });

const me = { id: 'me', name: 'Ann' };

test('email invite is disabled and marked coming soon; the owner is listed', () => {
  setLocale('en');
  render(<SharePanel me={me} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveAttribute('data-studio', 'share-panel');
  const email = screen.getByRole('textbox');
  expect(email).toBeDisabled();
  expect(email).toHaveAccessibleDescription(/coming soon|preview link/i);
  expect(dialog.querySelector('[data-studio="invite-email"]')).toHaveAttribute('data-off');
  for (const button of dialog.querySelectorAll<HTMLButtonElement>('[data-studio="invite-email"] button')) expect(button).toBeDisabled();
  expect(dialog.querySelector('[data-studio="invite-people"]')).toHaveTextContent('Ann');
  assertNoHangul(dialog, 'en');
});

test('copy link works only with a preview link', async () => {
  const onCopyLink = vi.fn();
  const { rerender } = render(<SharePanel me={me} onCopyLink={onCopyLink} onClose={vi.fn()} />);
  const copy = () => document.querySelector<HTMLButtonElement>('[data-studio="invite-copy-link"]')!;
  expect(copy()).toBeDisabled();
  rerender(<SharePanel me={me} previewLink="https://example.test/p/x" onCopyLink={onCopyLink} onClose={vi.fn()} />);
  await userEvent.click(copy());
  expect(onCopyLink).toHaveBeenCalledWith('https://example.test/p/x');
  expect(await screen.findByRole('status')).toBeInTheDocument();
});

test('Escape, the close button and the scrim close it', async () => {
  const onClose = vi.fn();
  render(<SharePanel me={me} onCopyLink={vi.fn()} onClose={onClose} />);
  await userEvent.keyboard('{Escape}');
  await userEvent.click(document.querySelector<HTMLElement>('[data-studio="modal-close"]')!);
  await userEvent.pointer({ keys: '[MouseLeft]', target: document.querySelector<HTMLElement>('.oc-sv5m-scrim')! });
  expect(onClose).toHaveBeenCalledTimes(3);
  onClose.mockClear();
  await userEvent.click(screen.getByRole('dialog'));
  expect(onClose).not.toHaveBeenCalled();
});

const ownerState = {
  enabled: true, access: 'owner' as const, workId: 'w1',
  members: [
    { kind: 'owner' as const, id: 'a', name: 'ann@example.invalid', access: 'owner' as const },
    { kind: 'member' as const, id: 'b', name: 'ben@example.invalid', access: 'edit' as const },
    { kind: 'invite' as const, id: 'i1', name: 'cy@example.invalid', access: 'view' as const, expiresAt: 1 },
  ],
};

test('with sharing on the owner invites by email with a role, changes roles and removes people', async () => {
  setLocale('en');
  const next = { ...ownerState, members: ownerState.members.slice(0, 2) };
  const share = { state: ownerState, onState: vi.fn(), invite: vi.fn(async () => ownerState), setRole: vi.fn(async () => ownerState), revoke: vi.fn(async () => next) };
  render(<SharePanel me={me} share={share} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  expect(dialog.querySelector('[data-studio="invite-email"]')).not.toHaveAttribute('data-off');
  await userEvent.type(screen.getByRole('textbox'), 'dee@example.invalid{Enter}');
  await userEvent.selectOptions(dialog.querySelector<HTMLSelectElement>('[data-studio="invite-role"]')!, 'view');
  await userEvent.click(dialog.querySelector<HTMLButtonElement>('[data-studio="invite-send"]')!);
  expect(share.invite).toHaveBeenCalledWith('dee@example.invalid', 'view');
  expect(await screen.findByRole('status')).toHaveTextContent('dee@example.invalid');
  const rows = dialog.querySelectorAll('[data-studio="invite-member"]');
  expect([...rows].map(row => row.getAttribute('data-kind'))).toEqual(['owner', 'member', 'invite']);
  expect(rows[0]!.querySelector('[data-studio="member-revoke"]')).toBeNull();
  await userEvent.selectOptions(rows[1]!.querySelector<HTMLSelectElement>('[data-studio="member-role"]')!, 'view');
  expect(share.setRole).toHaveBeenCalledWith('member', 'b', 'view');
  await userEvent.click(rows[2]!.querySelector<HTMLButtonElement>('[data-studio="member-revoke"]')!);
  expect(share.revoke).toHaveBeenCalledWith('invite', 'i1');
  expect(share.onState).toHaveBeenLastCalledWith(next);
  assertNoHangul(dialog, 'en');
});

test('a member sees the list without invite or role controls', () => {
  const state = { ...ownerState, access: 'view' as const };
  const share = { state, onState: vi.fn(), invite: vi.fn(), setRole: vi.fn(), revoke: vi.fn() };
  render(<SharePanel me={me} share={share} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  expect(dialog.querySelector('[data-studio="invite-email"]')).toBeNull();
  expect(dialog.querySelector('[data-studio="member-role"]')).toBeNull();
  expect(dialog.querySelector('[data-studio="member-revoke"]')).toBeNull();
  expect(dialog.querySelectorAll('[data-studio="invite-member"]')).toHaveLength(3);
});

const teamVisibility = (canManage: boolean, link = false) => ({ value: 'workspace' as const, teamName: 'BRND 작가팀', canManage, link, onChange: vi.fn(async () => undefined) });

test('공개 범위 사다리: 관리자는 비공개·팀을 바꾸고, 링크 칸은 로그인·보기만·본문 제외를, 마켓은 올리기에서 따로라는 한 줄을 보인다', async () => {
  const visibility = teamVisibility(true);
  render(<SharePanel me={me} visibility={visibility} linkOn onCopyLink={vi.fn()} onClose={vi.fn()} />);
  const radios = screen.getAllByRole('radio');
  expect(radios).toHaveLength(2);
  expect(radios[1]).toBeChecked();
  expect(screen.getByText('BRND 작가팀')).toBeInTheDocument();
  await userEvent.click(radios[0]!);
  expect(visibility.onChange).toHaveBeenCalledWith('members');
  expect(document.querySelector('[data-studio="visibility-link"]')).toHaveTextContent('로그인한 사람만 · 보기만 · 회차 본문은 빼고');
  expect(document.querySelector('[data-studio="visibility-market"]')).toHaveTextContent('올리기에서 심사를 거쳐 따로');
  expect(document.querySelector('[data-studio="visibility-readonly"]')).toBeNull();
  // 비공개는 서버 규칙대로 소유자·초대한 사람·팀 관리자가 본다.
  expect(document.querySelector('[data-studio="visibility-option"][data-value="members"]')).toHaveTextContent('나, 이 작품에 초대한 사람, 팀 관리자만 봐요');
});

test('공개 범위: 관리자가 아니면 읽기만(선택 꺼짐·안내), 바꾸지 않는다', async () => {
  const visibility = teamVisibility(false);
  render(<SharePanel me={me} visibility={visibility} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled();
  expect(document.querySelector('[data-studio="visibility-readonly"]')).toHaveTextContent('소유자와 팀 관리자만');
  await userEvent.click(screen.getAllByRole('radio')[0]!);
  expect(visibility.onChange).not.toHaveBeenCalled();
});

test('공개 범위 바꾸기가 실패하면 오류를 보인다', async () => {
  const visibility = { ...teamVisibility(true), onChange: vi.fn(async () => { throw new Error('권한이 없어요'); }) };
  render(<SharePanel me={me} visibility={visibility} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  await userEvent.click(screen.getAllByRole('radio')[0]!);
  expect(await screen.findByRole('alert')).toHaveTextContent('권한이 없어요');
});

test('팀 작품도 링크도 아니면 공개 범위 칸이 없다(플래그 꺼짐과 같은 화면)', () => {
  render(<SharePanel me={me} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  expect(document.querySelector('[data-studio="visibility"]')).toBeNull();
});

const linkShare = () => ({ state: { enabled: true }, onState: vi.fn(), publish: vi.fn(), rotate: vi.fn(), revoke: vi.fn() });

test('워크스페이스가 꺼져 링크만 있으면 사다리 없이 예전처럼 링크 칸만 보인다', () => {
  render(<SharePanel me={me} link={linkShare()} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  expect(document.querySelector('[data-studio="visibility"]')).toBeNull();
  expect(document.querySelector('[data-studio="share-link-create"]')).not.toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
});

test('링크 기능이 꺼져 있으면 사다리에 링크 칸이 없다(소유자만 안내도 없다)', () => {
  render(<SharePanel me={me} visibility={teamVisibility(true)} linkOn={false} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  expect(document.querySelector('[data-studio="visibility"]')).not.toBeNull();
  expect(document.querySelector('[data-studio="visibility-link"]')).toBeNull();
  expect(document.querySelector('[data-studio="visibility-link-owner"]')).toBeNull();
});

test('관리자가 아니어도 팀 작품 행의 link 로 링크 칸 켜짐을 보인다', () => {
  render(<SharePanel me={me} visibility={teamVisibility(false, true)} linkOn onCopyLink={vi.fn()} onClose={vi.fn()} />);
  expect(document.querySelector('[data-studio="visibility-link"]')).toHaveAttribute('data-on');
  expect(document.querySelector('[data-studio="visibility-link-owner"]')).not.toBeNull();
});

test('공개 범위는 고르자마자 켜 보이고, 실패하면 되돌린다', async () => {
  let fail: (error: Error) => void = () => undefined;
  const visibility = { ...teamVisibility(true), onChange: vi.fn(() => new Promise<void>((_resolve, reject) => { fail = reject; })) };
  render(<SharePanel me={me} visibility={visibility} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  const [members, team] = screen.getAllByRole('radio');
  await userEvent.click(members!);
  expect(members).toBeChecked();
  fail(new Error('권한이 없어요'));
  expect(await screen.findByRole('alert')).toHaveTextContent('권한이 없어요');
  expect(team).toBeChecked();
});

test('여러 주소 초대가 중간에 실패해도 보낸 초대는 상태로 넘기고, 못 보낸 주소는 칩에 남는다', async () => {
  const afterFirst = { ...ownerState, members: [...ownerState.members, { kind: 'invite' as const, id: 'i2', name: 'a@example.invalid', access: 'edit' as const, expiresAt: 1 }] };
  const share = { state: ownerState, onState: vi.fn(), setRole: vi.fn(), revoke: vi.fn(),
    invite: vi.fn().mockResolvedValueOnce(afterFirst).mockRejectedValueOnce(new Error('너무 빨라요')) };
  render(<SharePanel me={me} share={share} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  await userEvent.type(screen.getByRole('textbox'), 'a@example.invalid, b@example.invalid ');
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-studio="invite-send"]')!);
  expect(await screen.findByRole('status')).toHaveTextContent('너무 빨라요');
  expect(share.onState).toHaveBeenCalledWith(afterFirst);
  expect([...document.querySelectorAll('[data-studio="email-chip"]')].map(chip => chip.textContent)).toEqual(['b@example.invalid']);
});

test('주소를 쓰고 Enter 없이 바로 초대를 눌러도 보낸다', async () => {
  const share = { state: ownerState, onState: vi.fn(), invite: vi.fn(async () => ownerState), setRole: vi.fn(), revoke: vi.fn() };
  render(<SharePanel me={me} share={share} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  await userEvent.type(screen.getByRole('textbox'), 'dee@example.invalid');
  expect(document.querySelector('[data-studio="invite-send"]')).toBeEnabled();
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-studio="invite-send"]')!);
  expect(share.invite).toHaveBeenCalledWith('dee@example.invalid', 'edit');
});

test('900 미만은 바텀 시트: 제목이 시트 머리에 있고 X·Esc·바깥 누르기로 닫힌다', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 899px)', addEventListener() {}, removeEventListener() {} }));
  try {
    const onClose = vi.fn();
    render(<SharePanel me={me} onCopyLink={vi.fn()} onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: '함께 만들 사람 초대' });
    expect(dialog).toHaveTextContent('함께 만들 사람 초대');
    expect(dialog.querySelector('[data-studio="share-panel"]')).not.toBeNull();
    expect(document.querySelector('.oc-sv5m-scrim')).toBeNull();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(within(dialog).getAllByRole('button', { name: '닫기' })[0]!);
    const backdrop = [...document.querySelectorAll<HTMLButtonElement>('button[tabindex="-1"]')].find(button => !dialog.contains(button))!;
    await userEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(3);
  } finally { vi.unstubAllGlobals(); }
});

test('여러 이메일을 칩으로 넣으면 차례로 초대한다', async () => {
  const share = { state: ownerState, onState: vi.fn(), invite: vi.fn(async () => ownerState), setRole: vi.fn(), revoke: vi.fn() };
  render(<SharePanel me={me} share={share} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  await userEvent.type(screen.getByRole('textbox'), 'a@example.invalid, b@example.invalid ');
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-studio="invite-send"]')!);
  expect(share.invite.mock.calls).toEqual([['a@example.invalid', 'edit'], ['b@example.invalid', 'edit']]);
  expect(await screen.findByRole('status')).toHaveTextContent('2');
  expect(document.querySelectorAll('[data-studio="email-chip"]')).toHaveLength(0);
});

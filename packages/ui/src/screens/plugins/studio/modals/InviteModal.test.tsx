import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { InviteModal } from './InviteModal.tsx';

afterEach(() => { setLocale('ko'); });

const me = { id: 'me', name: 'Ann' };

test('email invite is disabled and marked coming soon; the owner is listed', () => {
  setLocale('en');
  render(<InviteModal me={me} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveAttribute('data-studio', 'invite-modal');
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
  const { rerender } = render(<InviteModal me={me} onCopyLink={onCopyLink} onClose={vi.fn()} />);
  const copy = () => document.querySelector<HTMLButtonElement>('[data-studio="invite-copy-link"]')!;
  expect(copy()).toBeDisabled();
  rerender(<InviteModal me={me} previewLink="https://example.test/p/x" onCopyLink={onCopyLink} onClose={vi.fn()} />);
  await userEvent.click(copy());
  expect(onCopyLink).toHaveBeenCalledWith('https://example.test/p/x');
  expect(await screen.findByRole('status')).toBeInTheDocument();
});

test('Escape, the close button and the scrim close it', async () => {
  const onClose = vi.fn();
  render(<InviteModal me={me} onCopyLink={vi.fn()} onClose={onClose} />);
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
  render(<InviteModal me={me} share={share} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  expect(dialog.querySelector('[data-studio="invite-email"]')).not.toHaveAttribute('data-off');
  await userEvent.type(screen.getByRole('textbox'), 'dee@example.invalid');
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
  render(<InviteModal me={me} share={share} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  expect(dialog.querySelector('[data-studio="invite-email"]')).toBeNull();
  expect(dialog.querySelector('[data-studio="member-role"]')).toBeNull();
  expect(dialog.querySelector('[data-studio="member-revoke"]')).toBeNull();
  expect(dialog.querySelectorAll('[data-studio="invite-member"]')).toHaveLength(3);
});

import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import type { StudioLinkOpenResponse, StudioLinkState } from '@opencharacter/core/studio';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { SharedWorldView } from '../shared/SharedWorldView.tsx';
import { AcceptInviteModal } from './AcceptInviteModal.tsx';
import { InviteModal } from './InviteModal.tsx';

afterEach(() => { setLocale('ko'); });

const me = { id: 'me', name: 'Ann' };
const made: StudioLinkState = { enabled: true, link: { linkId: 'L1', packId: 'p', revision: 1, createdAt: 1, updatedAt: 1, url: 'https://app.example.invalid/s#' + 'T'.repeat(43) } };
const data: StudioLinkOpenResponse = {
  revision: 3, updatedAt: 1,
  snapshot: {
    version: 1, packId: 'rune-children', title: 'Rune Children', tagline: 'tag',
    characters: [{ id: 'lun', name: 'Lun', persona: 'summary', anchors: ['fixed fact'] }, { id: 'ari', name: 'Ari', persona: 'second' }],
    bonds: [{ a: 'lun', b: 'ari', label: 'partners' }], lore: [{ id: 'l', keys: ['rune'], content: 'world note' }],
    factions: [{ id: 'f', name: 'Guild', members: ['lun'] }], places: [{ id: 'p', name: 'Town', x: 1, y: 1, members: ['ari'] }], timeline: [{ id: 't', date: 'Y1', title: 'Event' }],
  },
};

test('owner without a link sees create; creating shows the copy button, which copies the address', async () => {
  setLocale('en');
  const onState = vi.fn();
  const publish = vi.fn(async () => made);
  const onCopyLink = vi.fn();
  const { rerender } = render(<InviteModal me={me} onCopyLink={onCopyLink} onClose={vi.fn()}
    link={{ state: { enabled: true }, onState, publish, rotate: vi.fn(), revoke: vi.fn() }} />);
  await userEvent.click(document.querySelector('[data-studio="share-link-create"]')!);
  expect(publish).toHaveBeenCalled();
  await waitFor(() => expect(onState).toHaveBeenCalledWith(made));
  rerender(<InviteModal me={me} onCopyLink={onCopyLink} onClose={vi.fn()}
    link={{ state: made, onState, publish, rotate: vi.fn(), revoke: vi.fn() }} />);
  await userEvent.click(document.querySelector('[data-studio="share-link-copy"]')!);
  expect(onCopyLink).toHaveBeenCalledWith(made.link!.url);
  assertNoHangul(screen.getByRole('dialog'), 'en');
});

test('refresh, new address and revoke call the owner actions; a link made on another device cannot be copied', async () => {
  const publish = vi.fn(async () => made);
  const rotate = vi.fn(async () => made);
  const revoke = vi.fn(async () => ({ enabled: true }));
  const onState = vi.fn();
  const other: StudioLinkState = { enabled: true, link: { ...made.link!, url: undefined as never } };
  delete (other.link as { url?: string }).url;
  render(<InviteModal me={me} onCopyLink={vi.fn()} onClose={vi.fn()} link={{ state: other, onState, publish, rotate, revoke }} />);
  expect(document.querySelector('[data-studio="share-link-copy"]')).toBeDisabled();
  await userEvent.click(document.querySelector('[data-studio="share-link-refresh"]')!);
  await userEvent.click(document.querySelector('[data-studio="share-link-rotate"]')!);
  await userEvent.click(document.querySelector('[data-studio="share-link-revoke"]')!);
  await waitFor(() => expect([publish, rotate, revoke].map(fn => fn.mock.calls.length)).toEqual([1, 1, 1]));
});

test('no link section without a link prop', () => {
  render(<InviteModal me={me} onCopyLink={vi.fn()} onClose={vi.fn()} />);
  expect(document.querySelector('[data-studio="share-link"]')).toBeNull();
});

test('pasting a link opens the read-only view with no edit controls; a revoked link shows the error', async () => {
  setLocale('en');
  const open = vi.fn()
    .mockRejectedValueOnce(new Error('This link is invalid or has already been revoked.'))
    .mockResolvedValueOnce(data);
  render(<AcceptInviteModal link={{ open }} onOpenWork={vi.fn()} onClose={vi.fn()} />);
  const input = document.querySelector<HTMLInputElement>('[data-studio="share-link-address"]')!;
  await userEvent.type(input, 'https://app.example.invalid/s#x');
  await userEvent.click(document.querySelector('[data-studio="share-link-open"]')!);
  expect(await screen.findByRole('status')).toHaveTextContent(/revoked/);
  await userEvent.click(document.querySelector('[data-studio="share-link-open"]')!);
  const view = await waitFor(() => document.querySelector('[data-studio="shared-view"]')!);
  expect(view).toHaveTextContent('Rune Children');
  // 검색칸만 있고 고치는 칸(글 입력·편집 영역)은 없다.
  expect(view.querySelector('input:not([type="search"]), textarea, select, [contenteditable]')).toBeNull();
  expect(view.querySelector('[data-studio="world-view-only"]')).toHaveTextContent('View only · Opened from a share link');
  expect(view.querySelector('[data-studio="shared-readonly"]')).toBeInTheDocument();
});

test('shared view is the world tab in view-only mode: names resolve in the graph and the lists switch', async () => {
  setLocale('en');
  render(<SharedWorldView data={data} />);
  const view = document.querySelector<HTMLElement>('[data-studio="shared-view"]')!;
  expect(view.querySelector('[data-studio="world"]')).toHaveAttribute('data-view-only');
  const people = [...view.querySelectorAll<HTMLElement>('[data-studio="world-person"]')];
  expect(people.map(p => p.title)).toEqual(expect.arrayContaining(['Lun', 'Ari']));
  // 스냅샷의 세력·장소 구성원으로 상자를 묶는다(장소 상자는 표식이 붙는다).
  expect([...view.querySelectorAll<HTMLElement>('[data-studio="world-group"]')].map(g => [g.getAttribute('aria-label'), g.dataset.kind])).toEqual([['Guild', 'faction'], ['Town', 'place']]);
  await userEvent.click(people.find(p => p.title === 'Lun')!);
  expect(view.querySelector('[data-studio="world-person-card"]')).toHaveTextContent('partners');
  expect(view.querySelector('[data-studio="world-tie-add"]')).toBeNull();
  await userEvent.click(view.querySelector('[data-studio="world-list-tab"][data-list="timeline"]')!);
  expect(view.querySelector('[data-studio="world-lists"]')).toHaveTextContent('Event');
  assertNoHangul(view, 'en');
});

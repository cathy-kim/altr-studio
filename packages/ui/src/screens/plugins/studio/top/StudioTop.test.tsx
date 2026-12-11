import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { StudioTop } from './StudioTop.tsx';

afterEach(() => { setLocale('ko'); });

const sel = (container: HTMLElement, name: string) => container.querySelector<HTMLElement>('[data-studio="' + name + '"]');
const base = { title: 'Work', onInvite: vi.fn(), onPublish: vi.fn(), onExport: vi.fn(async () => undefined), onCopyLink: vi.fn() };

test('shows participants, invite, export and publish; there is no play button', async () => {
  setLocale('en');
  const onInvite = vi.fn();
  const onPublish = vi.fn();
  const { container } = render(<StudioTop {...base} kind="Story" published={false} onInvite={onInvite} onPublish={onPublish}
    people={[{ id: 'me', name: 'Ann' }, { id: 'b', name: 'Bo' }]} />);
  expect(sel(container, 'participants')!.querySelectorAll('[role=listitem]')).toHaveLength(2);
  expect(sel(container, 'save-state')).toHaveTextContent('Saved');
  expect(sel(container, 'publish')).toHaveTextContent('Publish');
  expect(screen.queryByRole('button', { name: /play/i })).toBeNull();
  await userEvent.click(sel(container, 'invite')!);
  await userEvent.click(sel(container, 'publish')!);
  expect(onInvite).toHaveBeenCalledOnce();
  expect(onPublish).toHaveBeenCalledOnce();
  assertNoHangul(container, 'en');
});

test('a published work shows Update and the published state', () => {
  setLocale('en');
  const { container } = render(<StudioTop {...base} published />);
  expect(sel(container, 'publish')).toHaveTextContent('Update');
  expect(sel(container, 'save-state')).toHaveTextContent('Published');
});

test('the export menu writes .ocpack, .docx and .zip and tells the file name', async () => {
  setLocale('en');
  const onExport = vi.fn(async (kind: string) => 'work.' + kind);
  const { container } = render(<StudioTop {...base} published={false} onExport={onExport} />);
  await userEvent.click(sel(container, 'export')!);
  const items = [...container.querySelectorAll<HTMLElement>('[data-studio="export-item"]')];
  expect(items.map(item => item.dataset.kind)).toEqual(['pack', 'docx', 'zip']);
  await userEvent.click(items[0]!);
  expect(onExport).toHaveBeenCalledWith('pack');
  expect(screen.queryByRole('menu')).toBeNull();
  expect(await screen.findByRole('status')).toHaveTextContent('work.pack');
});

test('ALTR World 게임(world.json) 줄은 World 게임 편집기를 열고 파일을 바로 쓰지 않는다', async () => {
  const onExport = vi.fn(async () => 'x');
  const onWorldGame = vi.fn();
  const { container } = render(<StudioTop {...base} published={false} onExport={onExport} onWorldGame={onWorldGame} />);
  await userEvent.click(sel(container, 'export')!);
  const row = sel(container, 'export-world')!;
  expect(row).toHaveAttribute('role', 'menuitem');
  expect(row).toHaveTextContent('ALTR World 게임');
  expect(row).toHaveTextContent('world.json');
  await userEvent.click(row);
  expect(onWorldGame).toHaveBeenCalledOnce();
  expect(onExport).not.toHaveBeenCalled();
  expect(screen.queryByRole('menu')).toBeNull();
});

test('World 게임을 열 수 없는 화면(보기 전용 등)에는 world.json 줄이 없다', async () => {
  const { container } = render(<StudioTop {...base} published={false} />);
  await userEvent.click(sel(container, 'export')!);
  expect(sel(container, 'export-world')).toBeNull();
});

test('world.json 줄은 다른 언어에서도 한글 없이 보인다', async () => {
  setLocale('en');
  const { container } = render(<StudioTop {...base} published={false} onWorldGame={vi.fn()} />);
  await userEvent.click(sel(container, 'export')!);
  expect(sel(container, 'export-world')).toHaveTextContent('ALTR World game');
  assertNoHangul(container, 'en');
});

test('a cancelled save shows no toast, and Escape closes the menu', async () => {
  const onExport = vi.fn(async () => undefined);
  const { container } = render(<StudioTop {...base} published={false} onExport={onExport} />);
  await userEvent.click(sel(container, 'export')!);
  await userEvent.click(container.querySelector<HTMLElement>('[data-kind="zip"]')!);
  expect(onExport).toHaveBeenCalledWith('zip');
  expect(screen.queryByRole('status')).toBeNull();
  await userEvent.click(sel(container, 'export')!);
  expect(screen.getByRole('menu')).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).toBeNull();
});

test('copy preview link copies only for a shared work; before that it opens the publish modal', async () => {
  const onCopyLink = vi.fn();
  const onPublish = vi.fn();
  const { container, rerender } = render(<StudioTop {...base} published={false} onCopyLink={onCopyLink} onPublish={onPublish} />);
  await userEvent.click(sel(container, 'export')!);
  expect(sel(container, 'export-link')).toHaveAttribute('data-off');
  await userEvent.click(sel(container, 'export-link')!);
  expect(onPublish).toHaveBeenCalledOnce();
  expect(onCopyLink).not.toHaveBeenCalled();

  rerender(<StudioTop {...base} published previewLink="https://example.test/p/x" onCopyLink={onCopyLink} onPublish={onPublish} />);
  await userEvent.click(sel(container, 'export')!);
  expect(sel(container, 'export-link')).not.toHaveAttribute('data-off');
  await userEvent.click(sel(container, 'export-link')!);
  expect(onCopyLink).toHaveBeenCalledWith('https://example.test/p/x');
  expect(onPublish).toHaveBeenCalledOnce();
  expect(await screen.findByRole('status')).toBeInTheDocument();
});

test('an export error is shown instead of a file name', async () => {
  const onExport = vi.fn(async () => { throw new Error('disk full'); });
  const { container } = render(<StudioTop {...base} published={false} onExport={onExport} />);
  await userEvent.click(sel(container, 'export')!);
  await userEvent.click(container.querySelector<HTMLElement>('[data-kind="docx"]')!);
  expect(await screen.findByRole('status')).toHaveTextContent('disk full');
});

test('넓은 폭 작품 경로: "작품 › 제목 ⌄" 에서 작품은 Studio › 작품, ⌄ 는 최근 작품 5개와 모든 작품, 기록은 저장 상태 옆', async () => {
  const onOpen = vi.fn();
  const onAll = vi.fn();
  const recent = Array.from({ length: 7 }, (_, i) => ({ id: 'w' + i, title: '작품 ' + i }));
  const { container } = render(<StudioTop {...base} title="작품 0" published={false}
    works={{ current: 'w0', recent, onOpen, onAll }} history={<button type="button" data-studio="versions">기록</button>} />);
  const path = sel(container, 'work-path')!;
  expect(path.textContent).toContain('작품');
  await userEvent.click(sel(container, 'work-path-works')!);
  expect(onAll).toHaveBeenCalledOnce();
  await userEvent.click(sel(container, 'work-switch')!);
  const items = [...container.querySelectorAll<HTMLElement>('[data-studio="work-switch-item"]')];
  expect(items.map(item => item.dataset.work)).toEqual(['w0', 'w1', 'w2', 'w3', 'w4']);
  expect(items[0]).toHaveAttribute('aria-current', 'page');
  await userEvent.click(items[0]!);
  expect(onOpen).not.toHaveBeenCalled();
  await userEvent.click(sel(container, 'work-switch')!);
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="work-switch-item"][data-work="w2"]')!);
  expect(onOpen).toHaveBeenCalledWith('w2');
  expect(sel(container, 'work-switch-menu')).toBeNull();
  await userEvent.click(sel(container, 'work-switch')!);
  await userEvent.click(sel(container, 'work-switch-all')!);
  expect(onAll).toHaveBeenCalledTimes(2);
  // 기록은 왼쪽 묶음(제목 · 저장 상태) 안에 있다
  expect(sel(container, 'save-state')!.parentElement!.querySelector('[data-studio="versions"]')).not.toBeNull();
});

test('작품 경로가 없으면(900 미만) 예전처럼 제목만 보인다', () => {
  const { container } = render(<StudioTop {...base} published={false} />);
  expect(sel(container, 'work-path')).toBeNull();
  expect(container.querySelector('.oc-sv5t__title')).toHaveTextContent('Work');
});

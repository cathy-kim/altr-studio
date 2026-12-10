import { setLocale } from '@opencharacter/core/locale';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DocsPanel, type DocEntry } from './DocsPanel.tsx';

const DOCS: DocEntry[] = [
  { id: 'ep1', heading: 'Episode 1', text: 'First line' },
  { id: 'ep2', heading: 'Episode 2', text: 'Second line' },
];

beforeEach(() => { vi.useFakeTimers(); setLocale('en'); });
afterEach(() => { vi.useRealTimers(); setLocale('ko'); });

const status = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-studio="doc-status"]')!;

test('editing a section saves only that section after the pause, then shows saved', async () => {
  const onSave = vi.fn(async () => {});
  const { container } = render(<DocsPanel docs={DOCS} onSave={onSave} delay={500} />);
  expect(status(container)).toHaveAttribute('data-status', 'saved');
  fireEvent.change(screen.getByRole('textbox', { name: 'Episode 2' }), { target: { value: 'Edited line' } });
  expect(status(container)).toHaveAttribute('data-status', 'pending');
  expect(onSave).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(600); });
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith({ ep2: 'Edited line' });
  expect(status(container)).toHaveAttribute('data-status', 'saved');
  expect(screen.getByRole('textbox', { name: 'Episode 2' })).toHaveValue('Edited line');
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(onSave).toHaveBeenCalledTimes(1);
});

test('a failed save shows the error status and keeps the edit', async () => {
  const onSave = vi.fn(async () => { throw new Error('disk full'); });
  const { container } = render(<DocsPanel docs={DOCS} onSave={onSave} delay={100} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Episode 1' }), { target: { value: 'Changed' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(onSave).toHaveBeenCalled();
  expect(status(container)).toHaveAttribute('data-status', 'error');
  expect(screen.getByRole('textbox', { name: 'Episode 1' })).toHaveValue('Changed');
});

test('read only never saves', async () => {
  const onSave = vi.fn(async () => {});
  render(<DocsPanel docs={DOCS} onSave={onSave} delay={100} readOnly />);
  expect(screen.getByRole('textbox', { name: 'Episode 1' })).toHaveAttribute('readonly');
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(onSave).not.toHaveBeenCalled();
});

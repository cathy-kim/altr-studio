import { setLocale } from '@opencharacter/core/locale';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ItemsEditor } from './ItemsEditor.tsx';

beforeEach(() => { vi.useFakeTimers(); setLocale('en'); });
afterEach(() => { vi.useRealTimers(); setLocale('ko'); });

const status = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-studio="items-status"]')!;

test('adding an item and naming it saves the whole list once, with a stable id and no empty fields', async () => {
  const onSave = vi.fn(async () => {});
  const { container } = render(<ItemsEditor items={[]} onSave={onSave} delay={500} />);
  expect(screen.getByText(/No items yet/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '+ Add item' }));
  const name = screen.getByRole('textbox', { name: 'Item name' });
  expect(name).toHaveValue('New item');
  fireEvent.change(name, { target: { value: 'Borrowed umbrella' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Effect' }), { target: { value: 'Use it on the way home.' } });
  expect(status(container)).toHaveAttribute('data-status', 'pending');
  await act(async () => { await vi.advanceTimersByTimeAsync(600); });
  expect(onSave).toHaveBeenCalledTimes(1);
  const [[saved]] = onSave.mock.calls as unknown as [[{ id: string; name: string; effect?: string; description?: string }[]]];
  expect(saved).toEqual([{ id: expect.stringMatching(/^item-[0-9a-f]{8}$/), name: 'Borrowed umbrella', effect: 'Use it on the way home.' }]);
  expect(status(container)).toHaveAttribute('data-status', 'saved');
});

test('renaming keeps the id and deleting removes the item', async () => {
  const onSave = vi.fn(async () => {});
  render(<ItemsEditor items={[{ id: 'umbrella', name: 'Umbrella' }, { id: 'bookmark', name: 'Bookmark', description: 'Dried flower' }]} onSave={onSave} delay={100} />);
  fireEvent.change(screen.getAllByRole('textbox', { name: 'Item name' })[0]!, { target: { value: 'Old umbrella' } });
  fireEvent.click(screen.getByRole('button', { name: 'Delete Bookmark' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(onSave).toHaveBeenLastCalledWith([{ id: 'umbrella', name: 'Old umbrella' }]);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});

test('a name with spaces around it is saved trimmed, as the pack schema stores it, and the field keeps what was typed', async () => {
  const onSave = vi.fn(async () => {});
  render(<ItemsEditor items={[{ id: 'umbrella', name: 'Umbrella' }]} onSave={onSave} delay={100} />);
  const name = screen.getByRole('textbox', { name: 'Item name' });
  fireEvent.change(name, { target: { value: 'Old ' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(onSave).toHaveBeenLastCalledWith([{ id: 'umbrella', name: 'Old' }]);
  expect(name).toHaveValue('Old ');
});

test('new items from the pack (reload, restore, another device) replace the list when nothing is unsaved', async () => {
  const onSave = vi.fn(async () => {});
  const { rerender } = render(<ItemsEditor items={[{ id: 'umbrella', name: 'Umbrella' }]} onSave={onSave} delay={100} />);
  rerender(<ItemsEditor items={[{ id: 'umbrella', name: 'Umbrella' }, { id: 'bookmark', name: 'Bookmark' }]} onSave={onSave} delay={100} />);
  expect(screen.getAllByRole('textbox', { name: 'Item name' }).map(input => (input as HTMLInputElement).value)).toEqual(['Umbrella', 'Bookmark']);
  // An unsaved edit is kept over a reload until it saves.
  fireEvent.change(screen.getAllByRole('textbox', { name: 'Item name' })[0]!, { target: { value: 'Mine' } });
  rerender(<ItemsEditor items={[{ id: 'umbrella', name: 'Theirs' }]} onSave={onSave} delay={100} />);
  expect(screen.getAllByRole('textbox', { name: 'Item name' })[0]).toHaveValue('Mine');
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(onSave).toHaveBeenLastCalledWith([{ id: 'umbrella', name: 'Mine' }, { id: 'bookmark', name: 'Bookmark' }]);
});

test('an empty name holds the save and says why', async () => {
  const onSave = vi.fn(async () => {});
  const { container } = render(<ItemsEditor items={[{ id: 'umbrella', name: 'Umbrella' }]} onSave={onSave} delay={100} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Item name' }), { target: { value: ' ' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(onSave).not.toHaveBeenCalled();
  expect(status(container)).toHaveAttribute('data-status', 'invalid');
  expect(status(container)).toHaveTextContent('Enter an item name.');
});

test('read only shows the items without add or delete and never saves', () => {
  const onSave = vi.fn(async () => {});
  render(<ItemsEditor items={[{ id: 'umbrella', name: 'Umbrella' }]} onSave={onSave} readOnly />);
  expect(screen.getByRole('textbox', { name: 'Item name' })).toHaveAttribute('readonly');
  expect(screen.queryByRole('button', { name: '+ Add item' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Delete Umbrella' })).toBeNull();
});

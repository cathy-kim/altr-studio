import { setLocale } from '@opencharacter/core/locale';
import type { LoreEntry, Story } from '@opencharacter/core/studio';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WorldLists, type WorldList } from './WorldLists.tsx';

beforeEach(() => { vi.useFakeTimers(); setLocale('en'); });
afterEach(() => { vi.useRealTimers(); setLocale('ko'); });

const lore: LoreEntry[] = [
  { id: 'nation-a', keys: ['Calvessa'], content: 'A western kingdom.', extensions: { category: 'Nation' } },
  { id: 'rule-1', keys: ['Runes'], content: 'Runes cast spells.', extensions: { category: 'Rule' } },
];
const story: Story = { variables: [], episodes: [{ id: 'f', title: 'F', goal: 'g', advanceWhen: 'w' }], timeline: [{ id: 't1', date: 'Year 975', title: 'The republic' }] };

function setup(list: WorldList, edit = true) {
  const handlers = { lore: vi.fn(async () => {}), timeline: vi.fn(), factions: vi.fn(), places: vi.fn() };
  const onList = vi.fn();
  render(<WorldLists lore={lore} story={story} list={list} onList={onList} delay={300} {...(edit ? { edit: handlers } : {})} />);
  return { handlers, onList };
}

test('lists show their counts and switch tabs', () => {
  const { onList } = setup('lore');
  expect(screen.getByRole('tab', { name: /Lore\s*2/ })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: /Timeline\s*1/ }));
  expect(onList).toHaveBeenCalledWith('timeline');
});

test('lore is grouped by category, the first one open, and an entry edited in place saves after typing stops', async () => {
  const { handlers } = setup('lore');
  expect(screen.getByText('Calvessa')).toBeInTheDocument();
  expect(screen.queryByText('Runes')).toBeNull();
  fireEvent.click(screen.getByText('Calvessa'));
  const text = screen.getByRole('textbox', { name: 'Content' });
  fireEvent.change(text, { target: { value: 'A western kingdom. Its capital is Keltika.' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
  expect(handlers.lore).toHaveBeenCalledWith({ ...lore[0], content: 'A western kingdom. Its capital is Keltika.' });
  expect(document.querySelector('[data-studio="world-lore-status"]')).toHaveAttribute('data-status', 'saved');
});

test('a timeline row is saved when its field is left, and rows can be added and removed', () => {
  const { handlers } = setup('timeline');
  const what = screen.getByRole('textbox', { name: 'What happened' });
  fireEvent.change(what, { target: { value: 'The republic falls' } });
  fireEvent.blur(what);
  expect(handlers.timeline).toHaveBeenLastCalledWith([{ id: 't1', date: 'Year 975', title: 'The republic falls' }]);
  fireEvent.click(screen.getByRole('button', { name: /Add entry/ }));
  expect(handlers.timeline).toHaveBeenLastCalledWith([story.timeline![0], { id: 'event-1', date: '?', title: 'New event' }]);
  fireEvent.click(screen.getByRole('button', { name: 'Delete The republic' }));
  expect(handlers.timeline).toHaveBeenLastCalledWith([]);
});

test('view-only lists have no inputs, add or delete buttons', () => {
  setup('timeline', false);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: /Add entry|Delete/ })).toBeNull();
  expect(screen.getByText('The republic')).toBeInTheDocument();
});

test('an empty list says so and offers to add when editable', () => {
  setup('factions');
  expect(screen.getByText('Nothing here yet')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Add entry/ })).toBeInTheDocument();
});

import { setLocale } from '@opencharacter/core/locale';
import type { Character, Pack } from '@opencharacter/core/studio';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WorldPanel, hasWorld } from './WorldPanel.tsx';

beforeEach(() => { vi.useFakeTimers(); setLocale('en'); });
afterEach(() => { vi.useRealTimers(); setLocale('ko'); });

const person = (id: string, name: string, tags?: string[]): Character => ({ id, name, persona: 'p', speech: 's', greeting: 'g', examples: [], ...(tags ? { tags } : {}) });
const pack: Pack = {
  manifest: { id: 'rune', version: '1.0.0', name: 'Rune', kind: 'story', creator: 'Studio', rating: '15', price: 0, license: 'private', recommendedProviders: [], tags: [] },
  characters: [person('rowan', 'Rowan', ['Tide']), person('mira', 'Mira', ['Tide']), person('tamsin', 'Tamsin', ['Ember'])],
  lore: [{ id: 'nation-a', keys: ['Calvessa'], content: 'A western kingdom.', extensions: { category: 'Nation' } }],
  story: {
    variables: [], episodes: [{ id: 'free', title: 'Free talk', goal: 'g', advanceWhen: 'w' }],
    bonds: [{ a: 'rowan', b: 'mira', label: 'teacher' }],
    factions: [{ id: 'z', name: 'Thornwell', members: ['rowan'] }],
    places: [{ id: 'moon', name: 'Glass Bay', x: 80, y: 10, members: ['mira'] }],
    timeline: [{ id: 't1', date: '975', title: 'Republic' }],
  },
};
const panel = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-studio="world"]')!;

test('the tab opens with the work only when the pack has world data', () => {
  expect(hasWorld(pack)).toBe(true);
  expect(hasWorld({ ...pack, story: { variables: [], episodes: pack.story!.episodes } })).toBe(false);
});

test('the graph and the lists show together, with the series filter from the cast tags', () => {
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} onSave={vi.fn(async () => true)} />);
  expect(container.querySelectorAll('[data-studio="world-group"]')).toHaveLength(3);
  expect(screen.getByRole('tab', { name: /Lore\s*1/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Ember' }));
  expect(container.querySelector('[data-person="rowan"]')).toHaveAttribute('data-dim');
  expect(container.querySelector('[data-person="tamsin"]')).not.toHaveAttribute('data-dim');
  expect(panel(container)).not.toHaveAttribute('data-view-only');
});

test('choosing a person lights their ties; a tie edit saves the story bonds through onSave', async () => {
  const onSave = vi.fn(async () => true);
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} onSave={onSave} />);
  fireEvent.click(container.querySelector('[data-person="rowan"]')!);
  expect(container.querySelector('[data-person="tamsin"]')).toHaveAttribute('data-dim');
  const card = screen.getByRole('complementary', { name: 'Rowan' });
  fireEvent.click(within(card).getByRole('button', { name: 'Remove the tie with Mira' }));
  await act(async () => { await Promise.resolve(); });
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ story: expect.objectContaining({ bonds: [] }) }));
});

test('editing a lore entry saves the pack with the new content', async () => {
  const onSave = vi.fn(async () => true);
  render(<WorldPanel pack={pack} assetUrl={() => undefined} onSave={onSave} delay={200} />);
  fireEvent.click(screen.getByText('Calvessa'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Content' }), { target: { value: 'A western kingdom with a great bay.' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ lore: [{ ...pack.lore[0], content: 'A western kingdom with a great bay.' }] }));
});

test('view only: no edit controls anywhere, and the share note when asked', () => {
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} viewOnlyNote />);
  expect(screen.getByRole('note')).toHaveTextContent('View only · Opened from a share link');
  expect(panel(container)).toHaveAttribute('data-view-only');
  expect(screen.queryByRole('button', { name: /^Character$|Add entry|Add a tie|Delete|Remove/ })).toBeNull();
  fireEvent.click(container.querySelector('[data-person="rowan"]')!);
  expect(screen.queryByRole('textbox', { name: /Tie with/ })).toBeNull();
  expect(screen.getByText('teacher')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Calvessa'));
  expect(screen.queryByRole('textbox', { name: 'Content' })).toBeNull();
});

test('a work with no characters shows the empty state', () => {
  render(<WorldPanel pack={{ ...pack, characters: [], lore: [] }} assetUrl={() => undefined} onSave={vi.fn(async () => true)} />);
  expect(screen.getByText('No characters yet')).toBeInTheDocument();
  expect(screen.getByText('No lore entries')).toBeInTheDocument();
});

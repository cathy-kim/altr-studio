import { setLocale } from '@opencharacter/core/locale';
import type { Bond, Character } from '@opencharacter/core/studio';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RelationGraph } from './RelationGraph.tsx';
import type { WorldGroup } from './world-model.ts';

beforeEach(() => setLocale('en'));
afterEach(() => setLocale('ko'));

const person = (id: string, name: string): Character => ({ id, name, persona: 'p', speech: 's', greeting: 'g', examples: [] });
const cast = [person('rowan', 'Rowan Thornwell'), person('pell', 'Pell'), person('mira', 'Mira'), person('tamsin', 'Tamsin')];
const groups: WorldGroup[] = [
  { id: 'faction:z', label: 'Thornwell', kind: 'faction', members: ['rowan', 'pell'] },
  { id: 'place:moon', label: 'Glass Bay', kind: 'place', members: ['mira'] },
  { id: '__other', label: 'No group', kind: 'other', members: ['tamsin'] },
];
const bonds: Bond[] = [{ a: 'pell', b: 'rowan', label: 'brother' }, { a: 'rowan', b: 'mira', label: 'teacher' }];
const node = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`[data-person="${id}"]`)!;

function setup(onBonds?: (b: Bond[]) => void, selected: string | null = null) {
  const onSelect = vi.fn();
  const view = render(<RelationGraph characters={cast} groups={groups} bonds={bonds} visible={new Set(cast.map(c => c.id))}
    selected={selected} onSelect={onSelect} assetUrl={() => undefined} onBonds={onBonds} />);
  return { ...view, onSelect };
}

test('every group is a box, and a place box carries the place mark', () => {
  const { container } = setup();
  const boxes = container.querySelectorAll('[data-studio="world-group"]');
  expect(boxes).toHaveLength(3);
  expect(within(boxes[1] as HTMLElement).getByText('Place')).toBeInTheDocument();
  expect(within(boxes[0] as HTMLElement).queryByText('Place')).toBeNull();
});

test('choosing a person lights only their first-degree ties and opens their card', () => {
  const { container, onSelect, rerender } = setup();
  fireEvent.click(node(container, 'rowan'));
  expect(onSelect).toHaveBeenCalledWith('rowan');
  rerender(<RelationGraph characters={cast} groups={groups} bonds={bonds} visible={new Set(cast.map(c => c.id))}
    selected="rowan" onSelect={onSelect} assetUrl={() => undefined} />);
  expect(node(container, 'rowan')).toHaveAttribute('data-focus');
  expect(node(container, 'pell')).not.toHaveAttribute('data-dim');
  expect(node(container, 'mira')).not.toHaveAttribute('data-dim');
  expect(node(container, 'tamsin')).toHaveAttribute('data-dim');
  expect(container.querySelectorAll('line[data-hot]')).toHaveLength(2);
  const card = screen.getByRole('complementary', { name: 'Rowan Thornwell' });
  expect(within(card).getByText('2 ties')).toBeInTheDocument();
});

test('the card edits a tie label on blur, removes a tie and adds one', () => {
  const onBonds = vi.fn();
  setup(onBonds, 'rowan');
  const label = screen.getByRole('textbox', { name: 'Tie with Mira' });
  fireEvent.change(label, { target: { value: 'sailing teacher' } });
  expect(onBonds).not.toHaveBeenCalled();
  fireEvent.blur(label);
  expect(onBonds).toHaveBeenLastCalledWith([bonds[0], { a: 'rowan', b: 'mira', label: 'sailing teacher' }]);
  fireEvent.click(screen.getByRole('button', { name: 'Remove the tie with Pell' }));
  expect(onBonds).toHaveBeenLastCalledWith([bonds[1]]);
  fireEvent.change(screen.getByRole('combobox', { name: 'Choose a character' }), { target: { value: 'tamsin' } });
  fireEvent.click(screen.getByRole('button', { name: /Add a tie/ }));
  expect(onBonds).toHaveBeenLastCalledWith([...bonds, { a: 'rowan', b: 'tamsin', label: 'Acquainted' }]);
});

test('without onBonds the card lists ties with no edit controls', () => {
  setup(undefined, 'rowan');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('button', { name: /Remove the tie/ })).toBeNull();
  expect(screen.getByText('teacher')).toBeInTheDocument();
});

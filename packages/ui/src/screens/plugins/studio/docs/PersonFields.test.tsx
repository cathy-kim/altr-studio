import type { Character } from '@opencharacter/core/studio';
import { setLocale } from '@opencharacter/core/locale';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PersonFields } from './PersonFields.tsx';

beforeEach(() => { vi.useFakeTimers(); setLocale('en'); });
afterEach(() => { vi.useRealTimers(); setLocale('ko'); });

const plain: Character = { id: 'taeju', name: 'Taeju', persona: 'The lighthouse keeper on the cape.', speech: 'Short.', greeting: '*He lifts the lamp.*', examples: [] };
const sora: Character = { ...plain, id: 'sora', name: 'Sora' };
const full: Character = {
  ...plain, role: 'Keeper', age: 20, intro: 'He climbs the stairs every night.',
  profile: { nature: 'Silent and cold.', secret: 'He still signals to her with the lamp.' },
  traits: [{ id: 'hold', name: 'Grip', low: 'Lets go', high: 'Holds on', value: 92 }],
  relations: { sora: 'Keeps the lamp with him.' },
  leave: { temper: 'high', hurt: ['coward'] },
};

/** Runs the save the panel asks for against a character, as the work screen does with the latest saved one. */
function saver(start: Character) {
  let current = start;
  const onSave = vi.fn(async (apply: (c: Character) => Character) => { current = apply(current); });
  return { onSave, latest: () => current };
}

const field = (c: HTMLElement, key: string) => c.querySelector<HTMLElement>('[data-studio="person-field"][data-field="' + key + '"]');

test('a person without the new fields shows only the folded add row', () => {
  const { container } = render(<PersonFields character={plain} characters={[plain]} onSave={async () => {}} />);
  expect(container.querySelectorAll('[data-studio="person-field"]')).toHaveLength(0);
  expect(container.querySelector('[data-studio="person-status"]')).toBeNull();
  const add = container.querySelector('details[data-studio="person-add"]')!;
  expect(add).not.toHaveAttribute('open');
  expect(add.querySelectorAll('[data-studio="person-add-field"]')).toHaveLength(15);
});

test('each filled field is its own section, in the design order', () => {
  const { container } = render(<PersonFields character={full} characters={[full, sora]} onSave={async () => {}} />);
  expect([...container.querySelectorAll('[data-studio="person-field"]')].map(el => el.getAttribute('data-field')))
    .toEqual(['role', 'age', 'intro', 'nature', 'secret', 'traits', 'relations', 'leave']);
  expect(screen.getByRole('textbox', { name: 'Role' })).toHaveValue('Keeper');
  expect(screen.getByRole('spinbutton', { name: 'Age' })).toHaveValue(20);
  expect(screen.getByRole('textbox', { name: 'Secret' })).toHaveValue('He still signals to her with the lamp.');
  // The other side of a relationship reads by name when the work has that person.
  expect(within(field(container, 'relations')!).getByText('Sora')).toBeInTheDocument();
});

test('editing a field saves only that field onto the latest character', async () => {
  const { onSave, latest } = saver(full);
  render(<PersonFields character={full} characters={[full]} onSave={onSave} delay={100} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Secret' }), { target: { value: 'He keeps the key.\n\nAlways.' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(latest()).toEqual({ ...full, profile: { nature: 'Silent and cold.', secret: 'He keeps the key.\n\nAlways.' } });
});

test('adding a folded field opens it; removing a field drops it from the person', async () => {
  const { onSave, latest } = saver(full);
  const { container } = render(<PersonFields character={full} characters={[full]} onSave={onSave} delay={100} />);
  fireEvent.click(container.querySelector('[data-studio="person-add-field"][data-field="home"]')!);
  const home = screen.getByRole('textbox', { name: 'Usual place' });
  fireEvent.change(home, { target: { value: 'The cape' } });
  fireEvent.click(screen.getByRole('button', { name: 'Remove Sore spots and reactions' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(latest().home).toBe('The cape');
  expect(latest()).not.toHaveProperty('leave');
  expect(field(container, 'leave')).toBeNull();
});

test('a trait value out of range holds the save and names the field', async () => {
  const onSave = vi.fn(async () => {});
  const { container } = render(<PersonFields character={full} characters={[full]} onSave={onSave} delay={100} />);
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Value (0-100)' }), { target: { value: '140' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(onSave).not.toHaveBeenCalled();
  const status = container.querySelector('[data-studio="person-status"]')!;
  expect(status).toHaveAttribute('data-status', 'invalid');
  expect(status).toHaveTextContent('Check the Trait axes field.');
  expect(field(container, 'traits')).toHaveAttribute('data-invalid', 'true');
});

test('relations rows, temper choice and line lists write the schema shape', async () => {
  const { onSave, latest } = saver(plain);
  const { container } = render(<PersonFields character={plain} characters={[plain, sora]} onSave={onSave} delay={100} />);
  fireEvent.click(container.querySelector('[data-studio="person-add-field"][data-field="relations"]')!);
  fireEvent.click(within(field(container, 'relations')!).getByRole('button', { name: '+ Add row' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Other character id' }), { target: { value: 'sora' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Sora · Text' }), { target: { value: 'Sora.' } });
  fireEvent.click(container.querySelector('[data-studio="person-add-field"][data-field="leave"]')!);
  fireEvent.change(within(field(container, 'leave')!).getByRole('combobox', { name: 'Temper' }), { target: { value: 'low' } });
  fireEvent.change(within(field(container, 'leave')!).getByRole('textbox', { name: 'Hurtful words' }), { target: { value: 'coward\n\n drifter ' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(latest()).toEqual({ ...plain, relations: { sora: 'Sora.' }, leave: { temper: 'low', hurt: ['coward', 'drifter'] } });
});

test('read only: no add row, no remove buttons', () => {
  const { container } = render(<PersonFields character={full} characters={[full]} onSave={async () => {}} readOnly />);
  expect(container.querySelector('[data-studio="person-add"]')).toBeNull();
  expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
});

test('saved relationship and greeting rows read by name when the work has that person, else by the id in muted text', () => {
  const person: Character = { ...full, relations: { sora: 'Keeps the lamp with him.', sebin: 'A boat to give back.' }, castGreetings: { yuna: 'Yuna, the window.' } };
  const { container } = render(<PersonFields character={person} characters={[person, sora]} onSave={async () => {}} />);
  const who = (key: string) => [...container.querySelectorAll<HTMLElement>('[data-field="' + key + '"] [data-studio="person-row-who"]')]
    .map(el => [el.textContent, el.getAttribute('data-known')]);
  expect(who('relations')).toEqual([['Sora', 'true'], ['sebin', 'false']]);
  expect(who('castGreetings')).toEqual([['yuna', 'false']]);
  // A saved row shows no id field; the id picker is only for a row just added.
  expect(within(field(container, 'relations')!).queryByRole('combobox', { name: 'Other character id' })).toBeNull();
  expect(within(field(container, 'relations')!).queryByText('sora')).toBeNull();
});

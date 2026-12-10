import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import type { FlowGraph, FlowNode } from '../../state/flow-graph.ts';
import { EMPTY_LAYOUT } from '../../state/layout.ts';
import { FlowBoard } from '../FlowBoard.tsx';
import type { NodeFieldKey, NodeFieldValues } from './fields.ts';
import { NodeForm, type NodeFormProps } from './NodeForm.tsx';

afterEach(() => { setLocale('ko'); });

const episode: FlowNode = { id: 'ep:3', kind: 'episode', title: 'Handover', ref: { type: 'episode', id: '3' } };
const values: NodeFieldValues = { prompt: 'Two hands hold out a book.', summary: 'She picks a book.', script: '"This one fits."', cond: 'The guest takes the book.' };
const images = ['img://v1', 'img://v2', 'img://v3'];

function form(props: Partial<NodeFormProps> = {}) {
  const base: NodeFormProps = { node: episode, values, onField: vi.fn(), onAsk: vi.fn(), model: 'Claude' };
  return { ...base, ...props };
}
const root = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-studio="node-form"]')!;

test('an episode shows its picture with versions and every field in order, labelled in the locale', () => {
  setLocale('en');
  const { container } = render(<NodeForm {...form({ images, version: 1 })} />);
  expect(root(container)).toHaveAttribute('data-node', 'ep:3');
  expect(root(container).querySelector('img')).toHaveAttribute('src', 'img://v2');
  expect(root(container)).toHaveTextContent('2 / 3');
  const labels = [...container.querySelectorAll('textarea')].map(el => el.getAttribute('aria-label'));
  expect(labels).toEqual(['Image prompt', 'Summary', 'Script', 'Condition to move on']);
  expect(screen.getByLabelText('Script')).toHaveValue('"This one fits."');
  expect(screen.getByPlaceholderText('How should this episode change?')).toBeInTheDocument();
  expect(root(container)).toHaveTextContent('Claude');
  assertNoHangul(container, 'en');
});

test('without a version the newest picture shows; the arrows step through versions and stop at the ends', async () => {
  setLocale('en');
  const onVersion = vi.fn();
  const { container, rerender } = render(<NodeForm {...form({ images, onVersion })} />);
  expect(root(container).querySelector('img')).toHaveAttribute('src', 'img://v3');
  expect(screen.getByRole('button', { name: 'Next version' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Previous version' }));
  expect(onVersion).toHaveBeenLastCalledWith(1);
  rerender(<NodeForm {...form({ images, onVersion, version: 0 })} />);
  expect(root(container)).toHaveTextContent('1 / 3');
  expect(screen.getByRole('button', { name: 'Previous version' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Next version' }));
  expect(onVersion).toHaveBeenLastCalledWith(1);
});

test('a node without pictures shows no picture, and fields the owner leaves out stay hidden', () => {
  setLocale('en');
  const { container } = render(<NodeForm {...form({ values: { summary: '' } })} />);
  expect(root(container).querySelector('img')).toBeNull();
  expect([...container.querySelectorAll('textarea')].map(el => el.getAttribute('aria-label'))).toEqual(['Summary']);
});

test('labels follow the node kind: a person has a voice, a greeting an opening line, a stage asks about the item', () => {
  setLocale('en');
  const cast: FlowNode = { id: 'cast:a', kind: 'cast', title: 'Ann', ref: { type: 'character', id: 'a' } };
  const { rerender } = render(<NodeForm {...form({ node: cast, values: { script: 'calm', cond: 'ignored' } })} />);
  expect(screen.getByLabelText('Voice')).toHaveValue('calm');
  expect(screen.queryByLabelText('Condition to move on')).toBeNull();
  const greet: FlowNode = { id: 'greet:a', kind: 'greeting', title: 'Ann', ref: { type: 'greeting', id: 'a' } };
  rerender(<NodeForm {...form({ node: greet, values: { script: 'Hello?' } })} />);
  expect(screen.getByLabelText('Opening line')).toHaveValue('Hello?');
  expect(screen.getByPlaceholderText('How should this item change?')).toBeInTheDocument();
});

test('an expressions node shows its faces with names', () => {
  const faces: FlowNode = { id: 'face:a', kind: 'expressions', title: 'Ann', ref: { type: 'expressions', id: 'a' } };
  const { container } = render(<NodeForm {...form({ node: faces, values: {}, faces: [{ src: 'img://calm', name: 'Calm' }, { src: 'img://smile', name: 'Smile' }] })} />);
  const shown = [...container.querySelectorAll('.oc-sv5n-faces span')].map(el => [el.textContent, el.querySelector('img')?.getAttribute('src')]);
  expect(shown).toEqual([['Calm', 'img://calm'], ['Smile', 'img://smile']]);
});

test('an edited field is sent once on blur, only when it changed; Escape puts the saved text back', async () => {
  setLocale('en');
  const onField = vi.fn<(key: NodeFieldKey, value: string) => void>();
  render(<NodeForm {...form({ onField })} />);
  const summary = screen.getByLabelText('Summary');
  await userEvent.click(summary);
  await userEvent.tab();
  expect(onField).not.toHaveBeenCalled();
  await userEvent.clear(summary);
  await userEvent.type(summary, 'She finds the right book.');
  expect(onField).not.toHaveBeenCalled();
  await userEvent.tab();
  expect(onField).toHaveBeenCalledTimes(1);
  expect(onField).toHaveBeenCalledWith('summary', 'She finds the right book.');
  const cond = screen.getByLabelText('Condition to move on');
  await userEvent.type(cond, ' Then rain stops.');
  await userEvent.keyboard('{Escape}');
  expect(cond).toHaveValue('The guest takes the book.');
  expect(onField).toHaveBeenCalledTimes(1);
});

test('asking sends the trimmed text for this node only and clears the box; Shift+Enter and empty text do not send', async () => {
  setLocale('en');
  const onAsk = vi.fn();
  render(<NodeForm {...form({ onAsk })} />);
  const ask = screen.getByPlaceholderText('How should this episode change?');
  const send = screen.getByRole('button', { name: 'Send' });
  expect(send).toBeDisabled();
  await userEvent.type(ask, '   {Enter}');
  expect(onAsk).not.toHaveBeenCalled();
  await userEvent.type(ask, 'make it night{Shift>}{Enter}{/Shift}');
  expect(onAsk).not.toHaveBeenCalled();
  await userEvent.keyboard('{Enter}');
  expect(onAsk).toHaveBeenCalledWith('make it night');
  expect(ask).toHaveValue('');
  await userEvent.type(ask, ' add rain ');
  expect(send).toBeEnabled();
  await userEvent.click(send);
  expect(onAsk).toHaveBeenLastCalledWith('add rain');
  expect(onAsk).toHaveBeenCalledTimes(2);
});

test('while the model works the picture shows the redraw veil and new asks wait', async () => {
  setLocale('en');
  const onAsk = vi.fn();
  const { container } = render(<NodeForm {...form({ images, onAsk, busy: true })} />);
  expect(container.querySelector('.oc-sv5n-shot__busy')).toHaveAttribute('data-on');
  expect(container.querySelector('.oc-sv5n-shot__busy')).toHaveTextContent('Redrawing');
  const ask = screen.getByPlaceholderText('Fixing');
  await userEvent.type(ask, 'again{Enter}');
  expect(onAsk).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
});

/** Owns the node texts the way the Studio screen does: an AI change marks the node fresh until it is kept or undone. */
function Owner({ onAskSpy }: { readonly onAskSpy?: (text: string) => void }) {
  const [vals, setVals] = useState(values);
  const [before, setBefore] = useState<NodeFieldValues | null>(null);
  const [vers, setVers] = useState(['img://v1']);
  const ask = (text: string) => {
    onAskSpy?.(text);
    setBefore(vals);
    setVals(v => ({ ...v, prompt: v.prompt + ' ' + text + '.' }));
    setVers(v => [...v, 'img://v' + (v.length + 1)]);
  };
  const undo = () => {
    if (before) setVals(before);
    setVers(v => v.slice(0, -1));
    setBefore(null);
  };
  return <NodeForm node={episode} values={vals} onField={(key, value) => setVals(v => ({ ...v, [key]: value }))} images={vers}
    onAsk={ask} fresh={before !== null} onKeep={() => setBefore(null)} onUndo={undo} model="Claude" />;
}

test('an AI change shows in the fields, glows on the first one, and can be kept or undone', async () => {
  setLocale('en');
  const { container } = render(<Owner />);
  const fresh = () => container.querySelector('.oc-sv5n-f[data-fresh]');
  const verdict = () => container.querySelector('.oc-sv5n-verdict')!;
  expect(fresh()).toBeNull();
  expect(verdict()).not.toHaveAttribute('data-show');
  await userEvent.type(screen.getByPlaceholderText('How should this episode change?'), 'at night{Enter}');
  expect(screen.getByLabelText('Image prompt')).toHaveValue('Two hands hold out a book. at night.');
  expect(fresh()).toHaveTextContent('Image prompt');
  expect(verdict()).toHaveAttribute('data-show');
  expect(root(container)).toHaveTextContent('2 / 2');
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByLabelText('Image prompt')).toHaveValue('Two hands hold out a book.');
  expect(root(container)).toHaveTextContent('1 / 1');
  expect(fresh()).toBeNull();
  await userEvent.type(screen.getByPlaceholderText('How should this episode change?'), 'warmer{Enter}');
  await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
  expect(fresh()).toBeNull();
  expect(screen.getByLabelText('Image prompt')).toHaveValue('Two hands hold out a book. warmer.');
});

test('inside the flow board the form opens under the selected node, and wheel or clicks on it neither zoom nor deselect', async () => {
  setLocale('en');
  const graph: FlowGraph = { kind: 'story', nodes: [episode], edges: [] };
  const onLayout = vi.fn();
  const onSelect = vi.fn();
  const { container } = render(<FlowBoard graph={graph} layout={EMPTY_LAYOUT} onLayout={onLayout} selected="ep:3" onSelect={onSelect}
    form={<NodeForm {...form()} />} />);
  const nodeForm = root(container);
  expect(nodeForm.closest('[data-flow-form]')).not.toBeNull();
  fireEvent.wheel(nodeForm, { deltaY: -400 });
  expect(onLayout).not.toHaveBeenCalled();
  fireEvent(screen.getByLabelText('Summary'), new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
  fireEvent(screen.getByLabelText('Summary'), new MouseEvent('pointerup', { bubbles: true, cancelable: true, button: 0 }));
  expect(onSelect).not.toHaveBeenCalled();
});

test('redraw asks for a new picture, the veil shows while it draws and the provider reason shows when it fails', async () => {
  setLocale('en');
  const onRedraw = vi.fn();
  const { container, rerender } = render(<NodeForm {...form({ images, onRedraw })} />);
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="node-redraw"]')!);
  expect(onRedraw).toHaveBeenCalledOnce();
  rerender(<NodeForm {...form({ images, onRedraw, drawing: true })} />);
  expect(container.querySelector('.oc-sv5n-shot__busy')).toHaveAttribute('data-on');
  expect(container.querySelector('[data-studio="node-redraw"]')).toBeDisabled();
  rerender(<NodeForm {...form({ images, onRedraw, drawError: 'Could not make the picture: no image tool' })} />);
  expect(screen.getByRole('alert')).toHaveTextContent('no image tool');
  expect(container.querySelector('.oc-sv5n-shot__busy')).not.toHaveAttribute('data-on');
  rerender(<NodeForm {...form({ images: [], onRedraw })} />);
  expect(container.querySelector('[data-studio="node-redraw"]')).not.toBeNull();
});

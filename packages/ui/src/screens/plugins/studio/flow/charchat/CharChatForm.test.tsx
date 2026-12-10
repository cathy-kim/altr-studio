import type { Pack } from '@opencharacter/core/studio';
import { setLocale } from '@opencharacter/core/locale';
import { fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import { packToFlow } from '../../state/flow-graph.ts';
import { CharChatForm } from './CharChatForm.tsx';

afterEach(() => { setLocale('ko'); });

const expressions = { calm: 'c.png', smile: 'sm.png', sad: 'sa.png', angry: 'an.png', shy: 'sh.png', surprise: 'su.png' };
const start: Pack = {
  manifest: { id: 'fixture', version: '1.0.0', name: 'fixture', kind: 'character', creator: 'me', rating: 'all', price: 0, license: 'CC-BY-4.0', recommendedProviders: [], tags: [] },
  characters: [{ id: 'hero', name: 'Hero', persona: 'p', speech: 's', greeting: 'Hello', examples: [], expressions, arcs: [{ id: 'a1', var: 'rapport', min: 0, max: 30, text: 'polite' }] }],
  lore: [],
};

let latest: Pack = start;
function Harness({ nodeId }: { readonly nodeId: string }) {
  const [pack, setPack] = useState(start);
  const node = packToFlow(pack).nodes.find(n => n.id === nodeId)!;
  return <CharChatForm pack={pack} node={node} onPack={next => { latest = next; setPack(next); }} image={p => 'pack://' + p} />;
}
const field = (root: HTMLElement, key: string) => root.querySelector<HTMLTextAreaElement>('[data-studio="node-form"] [data-field="' + key + '"]')!;

test('the tour ask step rings the ask box of a character chat form, and that box asks for this node', () => {
  setLocale('en');
  const asked: string[] = [];
  const node = packToFlow(start).nodes.find(n => n.id === 'greet:hero')!;
  const view = render(<CharChatForm pack={start} node={node} onPack={() => undefined} image={p => p} onAsk={text => asked.push(text)} tour />);
  const ring = view.container.querySelector<HTMLElement>('[data-tour="ask"]');
  expect(ring).toBe(view.container.querySelector('[data-studio="node-ask"]'));
  fireEvent.change(ring!.querySelector('input')!, { target: { value: 'Warmer greeting' } });
  fireEvent.click(ring!.querySelector('[data-studio="node-ask-send"]')!);
  expect(asked).toEqual(['Warmer greeting']);
  view.rerender(<CharChatForm pack={start} node={node} onPack={() => undefined} image={p => p} onAsk={text => asked.push(text)} />);
  expect(view.container.querySelector('[data-tour="ask"]')).toBeNull();
});

test('greeting form saves the edited line on blur', () => {
  setLocale('en');
  const { container } = render(<Harness nodeId="greet:hero" />);
  expect(container.querySelector('[data-studio="node-form"]')).toHaveAttribute('data-kind', 'greeting');
  const input = field(container, 'greeting');
  expect(input.value).toBe('Hello');
  fireEvent.change(input, { target: { value: 'Hi, new here?' } });
  expect(latest.characters[0]?.greeting).toBe('Hello');
  fireEvent.blur(input);
  expect(latest.characters[0]?.greeting).toBe('Hi, new here?');
});

test('stage form saves the advance condition into the arc', () => {
  const { container } = render(<Harness nodeId="stage:a1" />);
  const cond = field(container, 'condition');
  expect(cond.value).toBe('0~30');
  fireEvent.change(cond, { target: { value: '10~40' } });
  fireEvent.blur(cond);
  expect(latest.characters[0]?.arcs?.[0]).toMatchObject({ min: 10, max: 40 });
});

test('an invalid condition is not saved and the field returns to the saved value', () => {
  latest = start;
  const { container } = render(<Harness nodeId="stage:a1" />);
  const cond = field(container, 'condition');
  fireEvent.change(cond, { target: { value: 'whenever' } });
  fireEvent.blur(cond);
  expect(latest).toBe(start);
  expect(cond.value).toBe('0~30');
});

test('expressions form shows the six faces in order', () => {
  const { container } = render(<Harness nodeId="face:hero" />);
  const faces = [...container.querySelectorAll('[data-studio="expr"]')];
  expect(faces.map(f => f.getAttribute('data-expr'))).toEqual(['calm', 'smile', 'sad', 'angry', 'shy', 'surprise']);
  expect(faces[0]?.querySelector('img')).toHaveAttribute('src', 'pack://c.png');
});


test('the AI ask under a character chat form sends the request; a fresh change offers keep and undo', () => {
  setLocale('en');
  const asks: string[] = [];
  let kept = 0;
  let undone = 0;
  const node = packToFlow(start).nodes.find(n => n.id === 'greet:hero')!;
  const { container, rerender } = render(<CharChatForm pack={start} node={node} onPack={() => undefined} image={p => p}
    onAsk={text => asks.push(text)} model="ChatGPT" busy={false} fresh={false} onKeep={() => { kept += 1; }} onUndo={() => { undone += 1; }} />);
  expect(container.querySelector('[data-studio="verdict"]')).toBeNull();
  const input = container.querySelector<HTMLInputElement>('[data-studio="node-ask"] input')!;
  fireEvent.change(input, { target: { value: 'Make it warmer' } });
  fireEvent.click(container.querySelector('[data-studio="node-ask-send"]')!);
  expect(asks).toEqual(['Make it warmer']);
  rerender(<CharChatForm pack={start} node={node} onPack={() => undefined} image={p => p}
    onAsk={text => asks.push(text)} model="ChatGPT" busy fresh onKeep={() => { kept += 1; }} onUndo={() => { undone += 1; }} />);
  expect(container.querySelector('[data-studio="node-form"]')).toHaveAttribute('data-busy');
  fireEvent.click(container.querySelector('[data-studio="verdict-keep"]')!);
  fireEvent.click(container.querySelector('[data-studio="verdict-undo"]')!);
  expect([kept, undone]).toEqual([1, 1]);
});

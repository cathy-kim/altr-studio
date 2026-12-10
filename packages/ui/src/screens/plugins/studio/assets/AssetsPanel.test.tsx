import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { AssetsPanel, EXPRESSIONS } from './AssetsPanel.tsx';

afterEach(() => { setLocale('ko'); });

test('shows all six expression slots in order, with labels, empty ones marked', () => {
  setLocale('en');
  const { container } = render(<AssetsPanel expressions={{ calm: 'calm.png', smile: 'smile.png', angry: 'angry.png' }} />);
  const cells = [...container.querySelectorAll<HTMLElement>('[data-studio="expr"]')];
  expect(cells.map(c => c.dataset.expr)).toEqual([...EXPRESSIONS]);
  expect(cells).toHaveLength(6);
  expect(cells[0]!.querySelector('img')).toHaveAttribute('src', 'calm.png');
  expect(cells[2]).toHaveAttribute('data-empty');
  expect(cells[5]).not.toHaveAttribute('data-empty');
  expect(cells.every(c => (c.textContent ?? '').trim().length > 0)).toBe(true);
  assertNoHangul(container, 'en');
});

test('without expressions only the pictures grid shows', () => {
  const { container } = render(<AssetsPanel images={[{ id: 'a', src: 'a.png' }, { id: 'b', src: 'b.png' }]} />);
  expect(container.querySelectorAll('[data-studio="expr"]')).toHaveLength(0);
  expect(container.querySelectorAll('[data-studio="asset"]')).toHaveLength(2);
});

test('그림이 하나도 없는 작품은 빈 상태를 보인다(탭이 늘 보이므로)', () => {
  const { container } = render(<AssetsPanel />);
  const empty = container.querySelector('[data-studio="assets-empty"]');
  expect(empty).toHaveTextContent('아직 그림이 없어요');
  setLocale('en');
  const en = render(<AssetsPanel images={[]} />);
  expect(en.container.querySelector('[data-studio="assets-empty"]')).not.toBeNull();
  assertNoHangul(en.container, 'en');
});

test('표정 칸이나 그림이 있으면 빈 상태는 없다', () => {
  expect(render(<AssetsPanel expressions={{}} />).container.querySelector('[data-studio="assets-empty"]')).toBeNull();
  expect(render(<AssetsPanel images={[{ id: 'a', src: 'a.png' }]} />).container.querySelector('[data-studio="assets-empty"]')).toBeNull();
});

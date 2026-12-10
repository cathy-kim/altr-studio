import { expect, test } from 'vitest';
import { DEFAULT_TABS, closePanel, closedPanels, showPanel } from './tabs.ts';

test('a new work opens flow, canvas and preview with flow active', () => {
  expect(DEFAULT_TABS).toEqual({ open: ['flow', 'canvas', 'preview'], active: 'flow' });
  expect(closedPanels(DEFAULT_TABS)).toEqual(['world', 'assets', 'docs', 'page']);
});

test('showing a closed panel opens it in panel order and makes it active', () => {
  const s = showPanel(closePanel(DEFAULT_TABS, 'canvas'), 'docs');
  expect(s).toEqual({ open: ['flow', 'preview', 'docs'], active: 'docs' });
  expect(showPanel(s, 'canvas').open).toEqual(['flow', 'canvas', 'preview', 'docs']);
  expect(showPanel(s, 'flow')).toEqual({ open: s.open, active: 'flow' });
});

test('closing the active tab moves to the first remaining tab; the last tab stays', () => {
  const s = closePanel(DEFAULT_TABS, 'flow');
  expect(s).toEqual({ open: ['canvas', 'preview'], active: 'canvas' });
  expect(closePanel(s, 'preview')).toEqual({ open: ['canvas'], active: 'canvas' });
  const one = { open: ['canvas'] as const, active: 'canvas' as const };
  expect(closePanel(one, 'canvas')).toBe(one);
  expect(closePanel(DEFAULT_TABS, 'docs')).toBe(DEFAULT_TABS);
});

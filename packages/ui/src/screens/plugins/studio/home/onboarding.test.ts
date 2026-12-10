import { expect, test } from 'vitest';
import {
  ONBOARDED_KEY, TOUR, initialOnboarding, markOnboarded, onboardingReducer, onboardingSeen, readOnboarded, tipPlacement,
  type OnboardingAction, type OnboardingState, type OnboardingStorage,
} from './onboarding.ts';

function memory(): OnboardingStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); } };
}

const run = (state: OnboardingState, ...actions: OnboardingAction[]) => actions.reduce(onboardingReducer, state);

test('a first visit shows the welcome, the tips and the tour; a returning one shows none', () => {
  expect(initialOnboarding(false)).toEqual({ welcome: true, welcomeStep: 0, tips: true, guide: true, tour: null });
  expect(initialOnboarding(true)).toEqual({ welcome: false, welcomeStep: 0, tips: false, guide: false, tour: null });
});

test('welcome goes to page two, and closing it keeps the tour for the work screen', () => {
  const s = run(initialOnboarding(false), { type: 'welcome-next' }, { type: 'welcome-close' });
  expect(s).toMatchObject({ welcome: false, welcomeStep: 1, guide: true });
  expect(run(s, { type: 'tour-start' }).tour).toBe(0);
});

test('skipping the welcome drops the tips and the tour and marks it seen', () => {
  const start = initialOnboarding(false);
  const s = run(start, { type: 'welcome-skip' });
  expect(s).toMatchObject({ welcome: false, tips: false, guide: false });
  expect(onboardingSeen(start, { type: 'welcome-skip' })).toBe(true);
  expect(run(s, { type: 'tour-start' }).tour).toBeNull();
});

test('the tour walks four steps and the last next ends it and marks it seen', () => {
  let s = run(initialOnboarding(false), { type: 'welcome-close' }, { type: 'tour-start' });
  const steps: number[] = [];
  while (s.tour !== null) {
    steps.push(s.tour);
    if (s.tour === TOUR.length - 1) expect(onboardingSeen(s, { type: 'tour-next' })).toBe(true);
    else expect(onboardingSeen(s, { type: 'tour-next' })).toBeUndefined();
    s = onboardingReducer(s, { type: 'tour-next' });
  }
  expect(steps).toEqual([0, 1, 2, 3]);
  expect(s.guide).toBe(false);
});

test('replay brings everything back and clears the seen flag', () => {
  const done = initialOnboarding(true);
  expect(run(done, { type: 'replay' })).toEqual(initialOnboarding(false));
  expect(onboardingSeen(done, { type: 'replay' })).toBe(false);
  expect(onboardingSeen(done, { type: 'tour-end' })).toBe(true);
});

test('the seen flag round trips through storage and survives a throwing storage', () => {
  const store = memory();
  expect(readOnboarded(store)).toBe(false);
  markOnboarded(store, true);
  expect(store.data.get(ONBOARDED_KEY)).toBe('1');
  expect(readOnboarded(store)).toBe(true);
  markOnboarded(store, false);
  expect(readOnboarded(store)).toBe(false);
  const broken: OnboardingStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
  expect(readOnboarded(broken)).toBe(false);
  expect(() => markOnboarded(broken, true)).not.toThrow();
});

test('the tip sits right, left or below the ring', () => {
  const r = { x: 10, y: 20, w: 100, h: 50 };
  expect(tipPlacement(r, 'right')).toEqual({ left: 126, top: 70, transform: 'translateY(-100%)' });
  expect(tipPlacement(r, 'left')).toEqual({ left: -6, top: 70, transform: 'translate(-100%, -100%)' });
  expect(tipPlacement(r, 'bottom')).toEqual({ left: 10, top: 86 });
});

import { useCallback, useMemo, useReducer, useRef } from 'react';
import {
  initialOnboarding, markOnboarded, onboardingReducer, onboardingSeen, readOnboarded,
  type OnboardingAction, type OnboardingState, type OnboardingStorage,
} from './onboarding.ts';

export interface Onboarding extends OnboardingState {
  readonly dispatch: (action: OnboardingAction) => void;
}

function defaultStorage(): OnboardingStorage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

/** Onboarding shared by home (welcome, tips) and the work screen (tour); the seen flag lives in local storage. */
export function useOnboarding(storage: OnboardingStorage | null = defaultStorage()): Onboarding {
  const [state, apply] = useReducer(onboardingReducer, storage, s => initialOnboarding(readOnboarded(s)));
  const latest = useRef(state);
  latest.current = state;
  const dispatch = useCallback((action: OnboardingAction) => {
    const seen = onboardingSeen(latest.current, action);
    if (seen !== undefined) markOnboarded(storage, seen);
    apply(action);
  }, [storage]);
  return useMemo(() => ({ ...state, dispatch }), [state, dispatch]);
}

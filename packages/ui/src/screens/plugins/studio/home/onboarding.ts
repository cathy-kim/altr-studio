/** Onboarding state: the welcome popup on home, the tip slot over the composer, and the four step tour on the work screen. */
export const ONBOARDED_KEY = 'altr-v5-onboarded';

export interface OnboardingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function readOnboarded(storage: OnboardingStorage | null | undefined): boolean {
  try { return storage?.getItem(ONBOARDED_KEY) === '1'; } catch { return false; }
}

export function markOnboarded(storage: OnboardingStorage | null | undefined, on: boolean) {
  try {
    if (on) storage?.setItem(ONBOARDED_KEY, '1');
    else storage?.removeItem(ONBOARDED_KEY);
  } catch { /* storage can be blocked (private mode); the flags still change for this session */ }
}

/** Where a tour step points: the element on the work screen that carries data-tour="<key>". */
export type TourKey = 'chat' | 'node' | 'ask' | 'play';
export type TourSide = 'right' | 'bottom' | 'left';
export interface TourStep {
  /** 작업 화면 투어는 TourKey, 팀 홈 안내는 ws-head·ws-table. */
  readonly key: TourKey | 'ws-head' | 'ws-table';
  readonly side: TourSide;
  readonly title: string;
  readonly text: string;
  /** Wait before measuring, for a step whose target opens with an animation. */
  readonly delay?: number;
}
export const TOUR: readonly TourStep[] = [
  { key: 'chat', side: 'right', title: 'plugins-studio.v5CoachChatTitle', text: 'plugins-studio.v5CoachChatText' },
  { key: 'node', side: 'bottom', title: 'plugins-studio.v5CoachNodeTitle', text: 'plugins-studio.v5CoachNodeText' },
  { key: 'ask', side: 'left', title: 'plugins-studio.v5CoachAskTitle', text: 'plugins-studio.v5CoachAskText', delay: 420 },
  { key: 'play', side: 'bottom', title: 'plugins-studio.v5CoachPlayTitle', text: 'plugins-studio.v5CoachPlayText' },
];

export interface OnboardingState {
  readonly welcome: boolean;
  readonly welcomeStep: 0 | 1;
  /** The "what can be made" slot over the composer. */
  readonly tips: boolean;
  /** Run the tour when the work screen opens. */
  readonly guide: boolean;
  /** The tour step on screen, or null. */
  readonly tour: number | null;
}

export type OnboardingAction =
  | { type: 'welcome-next' }
  | { type: 'welcome-skip' }
  | { type: 'welcome-close' }
  | { type: 'tips-close' }
  | { type: 'replay' }
  | { type: 'tour-start' }
  | { type: 'tour-next' }
  | { type: 'tour-end' };

export function initialOnboarding(seen: boolean): OnboardingState {
  return { welcome: !seen, welcomeStep: 0, tips: !seen, guide: !seen, tour: null };
}

/** Pure transitions. Writing the seen flag is the caller's job: see {@link onboardingSeen}. */
export function onboardingReducer(state: OnboardingState, action: OnboardingAction): OnboardingState {
  switch (action.type) {
    case 'welcome-next': return { ...state, welcomeStep: 1 };
    case 'welcome-skip': return { ...state, welcome: false, tips: false, guide: false };
    case 'welcome-close': return { ...state, welcome: false };
    case 'tips-close': return { ...state, tips: false };
    case 'replay': return { welcome: true, welcomeStep: 0, tips: true, guide: true, tour: null };
    case 'tour-start': return state.guide ? { ...state, tour: 0 } : state;
    case 'tour-next': {
      if (state.tour === null) return state;
      if (state.tour >= TOUR.length - 1) return { ...state, tour: null, guide: false };
      return { ...state, tour: state.tour + 1 };
    }
    case 'tour-end': return { ...state, tour: null, guide: false };
  }
}

/** The seen flag an action leaves behind: true marks onboarding done, false clears it, undefined leaves it. */
export function onboardingSeen(state: OnboardingState, action: OnboardingAction): boolean | undefined {
  if (action.type === 'welcome-skip' || action.type === 'tour-end') return true;
  if (action.type === 'tour-next' && state.tour !== null && state.tour >= TOUR.length - 1) return true;
  if (action.type === 'replay') return false;
  return undefined;
}

export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/** Where the tip sits beside the ring: right and left align to the target's bottom edge, bottom drops below it. */
export function tipPlacement(rect: Rect, side: TourSide): { left: number; top: number; transform?: string } {
  if (side === 'right') return { left: rect.x + rect.w + 16, top: rect.y + rect.h, transform: 'translateY(-100%)' };
  if (side === 'left') return { left: rect.x - 16, top: rect.y + rect.h, transform: 'translate(-100%, -100%)' };
  return { left: rect.x, top: rect.y + rect.h + 16 };
}

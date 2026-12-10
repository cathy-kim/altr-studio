/** The panels of the work card, in the order the add menu and the tab strip list them. */
export const PANELS = ['flow', 'canvas', 'preview', 'world', 'assets', 'docs', 'page'] as const;
export type Panel = (typeof PANELS)[number];

export interface TabsState {
  readonly open: readonly Panel[];
  readonly active: Panel;
}

/** A new work opens with flow, canvas and preview; assets and docs come from the + menu. */
export const DEFAULT_TABS: TabsState = { open: ['flow', 'canvas', 'preview'], active: 'flow' };

/** Opens a panel (or brings an open one forward); open tabs keep the PANELS order. */
export function showPanel(state: TabsState, panel: Panel): TabsState {
  const open = state.open.includes(panel) ? state.open : PANELS.filter(p => p === panel || state.open.includes(p));
  return { open, active: panel };
}

/** Closes a panel. The last open tab cannot be closed; closing the active one moves to the first remaining tab. */
export function closePanel(state: TabsState, panel: Panel): TabsState {
  const open = state.open.filter(p => p !== panel);
  if (!open.length || open.length === state.open.length) return state;
  return { open, active: state.active === panel ? open[0]! : state.active };
}

export const closedPanels = (state: TabsState): Panel[] => PANELS.filter(p => !state.open.includes(p));

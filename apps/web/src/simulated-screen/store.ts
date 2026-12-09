import { act, initialScreen, type ScreenAction, type ScreenState } from "./screen";

let state = initialScreen;
const listeners = new Set<() => void>();

/** The simulated screen of the page: the component draws it, and the preview reads which programs run and prints their lines. */
export const simulatedScreen = {
  get: (): ScreenState => state,
  dispatch(action: ScreenAction) {
    const next = act(state, action);
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  },
  /** Calls `listener` after each change, until the returned function is called */
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

import { act, initialScreen, type ScreenAction, type ScreenState } from "./screen";

export function createSimulatedScreen() {
  let state = initialScreen;
  const listeners = new Set<() => void>();
  const dispatch = (action: ScreenAction) => {
    const next = act(state, action);
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  };

  return {
    get: (): ScreenState => state,
    dispatch,
    /** Calls `listener` after each change, until the returned function is called */
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

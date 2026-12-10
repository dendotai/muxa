import type { Program } from "./sample-project";
import {
  act,
  initialScreen,
  type ProgramLine,
  running,
  type ScreenAction,
  type ScreenState,
} from "./screen";

export function createSimulatedScreen() {
  let state = initialScreen;
  const listeners = new Set<() => void>();
  const actionListeners = new Set<(action: ScreenAction, before: ScreenState) => void>();
  const dispatch = (action: ScreenAction) => {
    const before = state;
    const next = act(state, action);
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
    for (const listener of actionListeners) listener(action, before);
  };

  return {
    get: (): ScreenState => state,
    dispatch,
    /** The screen of a new start of muxa, at the size it has and with the focus where it is */
    reset: () => dispatch({ type: "reset" }),
    /** Calls `listener` after each change, until the returned function is called */
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Calls `listener` with each action that changed the screen and the state before it, until the returned function is called */
    subscribeActions(listener: (action: ScreenAction, before: ScreenState) => void) {
      actionListeners.add(listener);
      return () => {
        actionListeners.delete(listener);
      };
    },
  };
}

/** The programs of the sample project, whatever runs them: which of them run, and where their lines go. */
export type Programs = {
  running(): Record<Program, boolean>;
  print(lines: ProgramLine[]): void;
};

/** The programs as the processes of a simulated screen. */
export function programsOf(screen: {
  get(): ScreenState;
  dispatch(action: ScreenAction): void;
}): Programs {
  return {
    running: () => running(screen.get()),
    print: (lines) => screen.dispatch({ type: "print", lines }),
  };
}

/** The simulated screen of the page: the component draws it, and the preview reads which programs run and prints their lines. */
export const simulatedScreen = createSimulatedScreen();

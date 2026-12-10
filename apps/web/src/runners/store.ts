import {
  type Program,
  type ProgramLine,
  type Programs,
  programsOf,
  type ScreenAction,
  type ScreenState,
  simulatedScreen,
} from "../simulated-screen";
import {
  entered,
  interrupted,
  printed,
  type Stream,
  startedStream,
  waitingTerminal,
} from "./concurrently";

/** What runs the root `dev` script of the sample project. */
export type Runner = "muxa" | "concurrently";

export type RunnerState = {
  runner: Runner;
  /** The terminal of concurrently, from the moment it opened on; undefined under muxa, which draws its own screen */
  stream?: Stream;
};

const underMuxa: RunnerState = { runner: "muxa" };
const every = (running: boolean): Record<Program, boolean> => ({
  api: running,
  web: running,
  database: running,
});

/**
 * The runner of the sample project and the programs it runs. Under muxa the programs are the
 * processes of the simulated screen, and print there. Under concurrently all three run until
 * `Ctrl-C`, and print into one stream.
 */
export function createProjectRunner({
  screen,
  now,
}: {
  screen: { get(): ScreenState; dispatch(action: ScreenAction): void };
  /** The time in milliseconds, which the lines of the database count from the start */
  now: () => number;
}) {
  let state = underMuxa;
  let startedAt = 0;
  /** Whether concurrently's programs run: not after `Ctrl-C` */
  let up = false;
  const muxaPrograms = programsOf(screen);
  const listeners = new Set<() => void>();
  const changeTo = (next: RunnerState) => {
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  };
  const changeStream = (change: (stream: Stream) => Stream) => {
    if (state.stream) changeTo({ ...state, stream: change(state.stream) });
  };
  const toMuxa = () => {
    up = false;
    changeTo(underMuxa);
  };

  return {
    get: (): RunnerState => state,
    running: (): Record<Program, boolean> =>
      state.runner === "muxa" ? muxaPrograms.running() : every(up),
    print(lines: ProgramLine[]) {
      if (state.runner === "muxa") muxaPrograms.print(lines);
      else if (up) changeStream((stream) => printed(stream, lines, now() - startedAt));
    },
    /** The terminal takes the screen's place and waits at its prompt: every program is stopped, and nothing has printed */
    openTerminal() {
      up = false;
      changeTo({ runner: "concurrently", stream: waitingTerminal() });
    },
    /** `bun run dev` with concurrently in the `dev` script: a new terminal, and the three programs start */
    startConcurrently() {
      up = true;
      startedAt = now();
      changeTo({ runner: "concurrently", stream: startedStream() });
    },
    /** `Ctrl-C` in concurrently's terminal: the three programs stop */
    interrupt() {
      if (!up) return;
      up = false;
      changeStream(interrupted);
    },
    /** A command at the prompt of concurrently's terminal */
    enter(command: string) {
      changeStream((stream) => entered(stream, command));
    },
    /** muxa runs the project: its screen takes the terminal's place, as a new start */
    startMuxa() {
      toMuxa();
      screen.dispatch({ type: "reset" });
    },
    /** The runner the page first showed. The screen has a reset of its own. */
    reset: toMuxa,
    isFirst: () => state === underMuxa,
    /** Calls `listener` after each change, until the returned function is called */
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  } satisfies Programs & Record<string, unknown>;
}

export type ProjectRunner = ReturnType<typeof createProjectRunner>;

/** The runner of the page's sample project, on the page's simulated screen. */
export const projectRunner = createProjectRunner({
  screen: simulatedScreen,
  now: () => Date.now(),
});

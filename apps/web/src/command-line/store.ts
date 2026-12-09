import { type CommandLineReading, firstCommandLine, readCommandLine } from "./command-line";

type StartReading = Extract<CommandLineReading, { processes: unknown }> & { text: string };

export type CommandLineState = {
  text: string;
  reading: CommandLineReading;
  /** The reading of the last text that starts processes: the processes the simulated screen runs */
  started: StartReading;
};

function stateOf(text: string, before?: CommandLineState): CommandLineState {
  const reading = readCommandLine(text);
  if ("processes" in reading) return { text, reading, started: { ...reading, text } };
  if (before) return { text, reading, started: before.started };
  throw new Error("The first command line starts no process");
}

export function createCommandLine() {
  const first = stateOf(firstCommandLine);
  let state = first;
  const listeners = new Set<() => void>();
  const changeTo = (next: CommandLineState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  return {
    get: () => state,
    set(text: string) {
      if (text !== state.text) changeTo(stateOf(text, state));
    },
    /** The first command again, with the processes it starts */
    reset() {
      if (state !== first) changeTo(first);
    },
    isFirst: () => state === first,
    /** Calls `listener` after each change, until the returned function is called */
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The command line of the page: every part that shows or edits it reads and writes it here. */
export const commandLine = createCommandLine();

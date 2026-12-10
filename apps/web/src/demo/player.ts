import type { SampleProjectEdits } from "../sample-project/edits";
import type { Preview } from "../sample-project/preview";
import type { ScreenAction, ScreenState } from "../simulated-screen";
import type { DemoAct, DemoStep } from "./steps";

/** What the demo acts on: the stores of the page, and the editor's open file. */
export type DemoStores = {
  /** Makes the sample project as the page first showed it */
  reset(): void;
  preview: Pick<Preview, "open" | "back" | "reload" | "fetch">;
  screen: { get(): ScreenState; dispatch(action: ScreenAction): void };
  edits: Pick<SampleProjectEdits, "text" | "setText" | "save">;
  openFile(path: string): void;
};

/** `setTimeout` and `clearTimeout`, or a test's clock. */
export type DemoTimer = {
  set(run: () => void, milliseconds: number): unknown;
  clear(handle: unknown): void;
};

export type DemoState = {
  /** The place of the step whose caption shows, or undefined while no demo plays */
  step: number | undefined;
  /** Whether each step waits for `next`: the demo of a visitor who asked for reduced motion */
  byHand: boolean;
};

/** How long a caption stays after the last act of its step. */
export const stepPause = 1800;
/** The time before each act, so the eye is on the caption first and then on the act. */
export const actPause = 500;
export const typingPause = 60;

type Move = { wait: number; run: () => void };

const stopped: DemoState = { step: undefined, byHand: false };

/**
 * The demo of the editor window: it runs the acts of each step with the pauses between them, or
 * one step for each `next` when `reducedMotion` tells so at `play`. `stop` leaves every store as
 * it is at that moment.
 */
export function createDemoPlayer({
  steps,
  stores,
  timer,
  reducedMotion,
}: {
  steps: readonly DemoStep[];
  stores: DemoStores;
  timer: DemoTimer;
  reducedMotion: () => boolean;
}) {
  let state = stopped;
  let waiting: unknown;
  const listeners = new Set<() => void>();
  const changeTo = (next: DemoState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  /** Puts `text` into the file's text in the editor, `typed` characters after the first `after`. */
  const insert = (path: string, after: string, typed: number, text: string) => {
    const before = stores.edits.text(path);
    const found = before?.indexOf(after) ?? -1;
    if (before === undefined || found < 0) return;
    const at = found + after.length + typed;
    stores.edits.setText(path, before.slice(0, at) + text + before.slice(at));
  };

  /** What an act runs: one call, or one for each character it types. */
  const runsOf = (act: DemoAct, characterByCharacter: boolean): (() => void)[] => {
    switch (act.type) {
      case "reset":
        return [() => stores.reset()];
      case "open-page":
        return [() => stores.preview.open(act.path)];
      case "page-back":
        return [() => stores.preview.back()];
      case "page-reload":
        return [() => stores.preview.reload()];
      case "request":
        return [
          () => {
            const init = { method: act.method, body: JSON.stringify(act.body) };
            // A request with no answer rejects, and the shop's own script catches that
            stores.preview.fetch(act.path, init).catch(() => undefined);
          },
        ];
      case "key":
        return [() => stores.screen.dispatch(act.action)];
      case "select-process":
        return [
          () => {
            const { processes } = stores.screen.get();
            const index = processes.findIndex(({ tabName }) => tabName === act.tabName);
            if (index >= 0) stores.screen.dispatch({ type: "select", index });
          },
        ];
      case "open-file":
        return [() => stores.openFile(act.path)];
      case "type":
        if (!characterByCharacter) return [() => insert(act.path, act.after, 0, act.text)];
        return [...act.text].map(
          (character, typed) => () => insert(act.path, act.after, typed, character),
        );
      case "save":
        return [() => stores.edits.save(act.path)];
    }
  };

  const clearWaiting = () => {
    if (waiting !== undefined) timer.clear(waiting);
    waiting = undefined;
  };

  const after = (milliseconds: number, run: () => void) => {
    waiting = timer.set(() => {
      waiting = undefined;
      run();
    }, milliseconds);
  };

  const runMoves = (moves: Move[], then: () => void) => {
    const [first, ...rest] = moves;
    if (!first) {
      then();
      return;
    }
    after(first.wait, () => {
      first.run();
      runMoves(rest, then);
    });
  };

  const playFrom = (step: number) => {
    const acts = steps[step]?.acts;
    if (!acts) {
      changeTo(stopped);
      return;
    }
    changeTo({ step, byHand: false });
    const moves = acts.flatMap((act) =>
      runsOf(act, true).map((run, index) => ({ wait: index === 0 ? actPause : typingPause, run })),
    );
    runMoves(moves, () => after(stepPause, () => playFrom(step + 1)));
  };

  const runAtOnce = (step: number) => {
    changeTo({ step, byHand: true });
    for (const act of steps[step]?.acts ?? []) for (const run of runsOf(act, false)) run();
  };

  return {
    steps,
    get: (): DemoState => state,
    /** Starts the demo from its first step, whatever plays now */
    play() {
      clearWaiting();
      if (steps.length === 0) return;
      if (reducedMotion()) runAtOnce(0);
      else playFrom(0);
    },
    /** Runs the next step at once, in a demo that goes by hand and has one */
    next() {
      if (!state.byHand || state.step === undefined || state.step + 1 >= steps.length) return;
      runAtOnce(state.step + 1);
    },
    /** Ends the demo where it is */
    stop() {
      clearWaiting();
      if (state !== stopped) changeTo(stopped);
    },
    /** Calls `listener` after each change of the state, until the returned function is called */
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type DemoPlayer = ReturnType<typeof createDemoPlayer>;

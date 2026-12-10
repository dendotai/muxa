import { firstCommandLine } from "../command-line";
import { concurrentlyCommand, type ProjectRunner, runDevCommand } from "../runners";
import { readDevScript, writeDevScript } from "../sample-project/dev-script";
import type { SampleProjectEdits } from "../sample-project/edits";
import type { Preview } from "../sample-project/preview";
import { running, type ScreenAction, type ScreenState, selectedText } from "../simulated-screen";
import { type TourStep, tourSteps } from "./steps";
import { noTicks, type Ticks, ticksAfter, type VisitorDeed } from "./things-to-try";
import {
  createVirtualVisitor,
  type Pointer,
  type TourTimer,
  type VisitorTarget,
} from "./virtual-visitor";

/** What the tour acts on: the stores of the page, the shop's elements and the editor's open file. */
export type TourStores = {
  /** Makes the sample project as the page first showed it */
  reset(): void;
  runner: Pick<ProjectRunner, "get" | "startConcurrently" | "interrupt" | "enter" | "startMuxa">;
  edits: Pick<SampleProjectEdits, "text" | "setText" | "save">;
  preview: Pick<Preview, "get" | "reset" | "subscribeRequests">;
  screen: {
    get(): ScreenState;
    dispatch(action: ScreenAction): void;
    subscribe(listener: () => void): () => void;
    subscribeActions(listener: (action: ScreenAction, before: ScreenState) => void): () => void;
  };
  /** A press on a link or a button of the shop, which runs the shop's own script */
  pressInShop(target: VisitorTarget): void;
  openFile(path: string): void;
  /** Tells of each save of a shop's file once the shop is compiled, and whether it compiled */
  subscribeCompiles(listener: (path: string, compiled: boolean) => void): () => void;
};

export type TourState = {
  /** The place of the step the tour is in, or undefined while there is no tour */
  step: number | undefined;
  /** Whether the message box of the step shows: not during the switch from concurrently to muxa */
  message: boolean;
  /** The pointer of the virtual visitor, while there is one */
  pointer: Pointer | undefined;
  /** What the visitor has done of the last step's list */
  ticks: Ticks;
};

/** The time between the acts of the switch from concurrently to muxa, so the eye follows each. */
export const switchPause = 700;

const rootPackageJson = "package.json";
const shopFiles = "web/src/";
const noTour: TourState = { step: undefined, message: false, pointer: undefined, ticks: noTicks };

/**
 * The guided tour of the editor window. Each step shows one message and waits for `next`. In the
 * first it runs the sample project under concurrently, in the second it stops that and starts
 * muxa, and a virtual visitor of the shop presses its links and buttons meanwhile, so the programs
 * print. However the tour ends, muxa runs the project after it.
 */
export function createTour({
  stores,
  timer,
  steps = tourSteps,
}: {
  stores: TourStores;
  timer: TourTimer;
  steps?: readonly TourStep[];
}) {
  let state = noTour;
  let waiting: unknown;
  // Whether the failed request of the step has printed, so the virtual visitor changes its ways once
  let failed = false;
  let unsubscribe: (() => void)[] = [];
  const listeners = new Set<() => void>();
  const changeTo = (change: Partial<TourState>) => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };

  const visitor = createVirtualVisitor({
    shop: {
      path: () => stores.preview.get().history.at(-1) ?? "/",
      press: (target) => stores.pressInShop(target),
    },
    timer,
    onPointer: (pointer) => changeTo({ pointer }),
  });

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

  /** The root `dev` script becomes `command`, by a save of the file, as a visitor saves it. */
  const saveDevScript = (command: string) => {
    const text = writeDevScript(stores.edits.text(rootPackageJson) ?? "", command);
    if (text === undefined) return;
    stores.edits.setText(rootPackageJson, text);
    stores.edits.save(rootPackageJson);
  };

  const select = (tabName: string | undefined) => {
    const index = stores.screen.get().processes.findIndex((process) => process.tabName === tabName);
    if (index >= 0) stores.screen.dispatch({ type: "select", index });
  };

  const did = (deed: VisitorDeed) => {
    if (state.step !== steps.length - 1) return;
    const ticks = ticksAfter(state.ticks, deed);
    if (ticks !== state.ticks) changeTo({ ticks });
  };

  const onRequest = ({
    method,
    path,
    status,
    running: programs,
  }: Parameters<Parameters<Preview["subscribeRequests"]>[0]>[0]) => {
    did({ type: "request", databaseRuns: programs.database });
    const step = state.step === undefined ? undefined : steps[state.step];
    // The request the database refused: every program runs, and the api answers 500
    const refused = method === "POST" && path === "/api/cart" && status === 500;
    if (!step?.failsOnce || failed || !refused || !programs.database) return;
    failed = true;
    visitor.lookAround();
    if (step.restsAfterFailure) visitor.rest();
  };

  const follow = () => {
    unsubscribe = [
      stores.preview.subscribeRequests(onRequest),
      stores.subscribeCompiles((path, compiled) => {
        if (compiled && path.startsWith(shopFiles)) did({ type: "shop-file-saved" });
      }),
      stores.screen.subscribe(() =>
        did({ type: "database", runs: running(stores.screen.get()).database }),
      ),
      stores.screen.subscribeActions((action, before) => {
        if (action.type === "copy-selection" && selectedText(before) !== undefined) {
          did({ type: "copied" });
        }
      }),
    ];
  };

  /** Everything the tour has in motion ends; the stores stay as they are. */
  const halt = () => {
    clearWaiting();
    visitor.stop();
    for (const end of unsubscribe) end();
    unsubscribe = [];
  };

  const startMuxa = () => {
    if (readDevScript(stores.edits.text(rootPackageJson) ?? "") === concurrentlyCommand) {
      saveDevScript(firstCommandLine);
    }
    stores.runner.startMuxa();
  };

  /** The second step: `Ctrl-C`, the muxa command in the file, `bun run dev`, and the muxa screen. */
  const switchToMuxa = () => {
    visitor.stop();
    failed = false;
    changeTo({ step: 1, message: false });
    stores.runner.interrupt();
    after(switchPause, () => {
      saveDevScript(firstCommandLine);
      after(switchPause, () => {
        stores.runner.enter(runDevCommand);
        after(switchPause, () => {
          startMuxa();
          // The cart is empty again, so the same press fails as under concurrently
          stores.preview.reset();
          select(steps[1]?.tabName);
          visitor.start();
          changeTo({ message: true });
        });
      });
    });
  };

  return {
    steps,
    get: (): TourState => state,
    /** Starts the tour from its first step, whatever it does now: the sample project as at the visit, under concurrently */
    start() {
      halt();
      stores.reset();
      saveDevScript(concurrentlyCommand);
      stores.runner.startConcurrently();
      stores.openFile(rootPackageJson);
      state = noTour;
      failed = false;
      changeTo({ step: 0, message: true });
      follow();
      visitor.start();
    },
    /** The button of the message box: the next step */
    next() {
      const { step, message } = state;
      if (step === undefined || !message || step + 1 >= steps.length) return;
      if (step === 0) {
        switchToMuxa();
        return;
      }
      const next = steps[step + 1];
      select(next?.tabName);
      if (next?.virtualVisitor) visitor.goOn();
      else visitor.stop();
      changeTo({ step: step + 1, message: true, ticks: noTicks });
    },
    /** Ends the tour: its close button, the Reset of the status bar. muxa runs the project after it. */
    end() {
      if (state.step === undefined) return;
      halt();
      if (stores.runner.get().runner === "concurrently") startMuxa();
      state = noTour;
      changeTo({});
    },
    /** A press or a key of the real visitor inside the window: the virtual one waits */
    visitorInput() {
      visitor.pause();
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

export type Tour = ReturnType<typeof createTour>;

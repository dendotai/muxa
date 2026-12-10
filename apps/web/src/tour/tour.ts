import { firstCommandLine } from "../command-line";
import { concurrentlyCommand, type ProjectRunner, runDevCommand } from "../runners";
import {
  devScriptJson,
  devScriptPlace,
  readDevScript,
  writeDevScript,
} from "../sample-project/dev-script";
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
  runner: Pick<
    ProjectRunner,
    "get" | "openTerminal" | "startConcurrently" | "interrupt" | "enter" | "startMuxa"
  >;
  edits: Pick<SampleProjectEdits, "text" | "savedText" | "setText" | "save">;
  preview: Pick<Preview, "get" | "reset" | "reload" | "subscribeRequests">;
  screen: {
    get(): ScreenState;
    dispatch(action: ScreenAction): void;
    subscribe(listener: () => void): () => void;
    subscribeActions(listener: (action: ScreenAction, before: ScreenState) => void): () => void;
  };
  /** A press on a link or a button of the shop, which runs the shop's own script */
  pressInShop(target: VisitorTarget): void;
  openFile(path: string): void;
  /** Puts the caret of the editor at a place of the open file's text, as a click there does */
  placeCaret(path: string, offset: number): void;
  /** Tells of each save of a shop's file once the shop is compiled, and whether it compiled */
  subscribeCompiles(listener: (path: string, compiled: boolean) => void): () => void;
};

export type TourState = {
  /** The place of the step the tour is in, or undefined while there is no tour */
  step: number | undefined;
  /** Whether the message box of the step shows: not while the acts run that a step begins with */
  message: boolean;
  /** Whether the request that fails in the step has failed and printed, so the message tells of it */
  failed: boolean;
  /** The pointer of the virtual visitor, while there is one */
  pointer: Pointer | undefined;
  /** What the visitor has done of the last step's list */
  ticks: Ticks;
};

/** The times between the acts of the tour, so each one is seen before the next. */
export const beats = {
  /** From the press on the first step's button to `bun run dev` in the terminal */
  beforeConcurrently: 400,
  /** From the start of concurrently to the shop in the preview */
  beforeShop: 800,
  /** From the shop, or the muxa screen, to the virtual visitor's first move */
  beforeVisitor: 1500,
  /** From `^C` to the caret at the end of the `dev` script */
  afterInterrupt: 700,
  /** From that caret to the first deleted character */
  afterCaret: 600,
  /** From the last deleted character to the first typed one */
  afterErase: 400,
  /** From the last typed character to the save */
  afterTyping: 500,
  /** From the save to the message of the step */
  afterSave: 400,
  /** From `bun run dev` at the prompt to the muxa screen */
  afterEnter: 700,
} as const;

/** A held Backspace: the key's repeat starts after a delay, and then deletes fast. */
export const eraseRepeatDelay = 350;
export const eraseRepeatTime = 14;
/** A typed character: a base time, times a factor that changes from one character to the next, and longer after a space. */
export const typeKeyBase = 55;
export const typeKeyFactors = [1.0, 0.7, 1.4, 0.8, 1.9, 0.6, 1.1, 0.9, 1.6, 0.75, 1.25, 0.85];
export const afterSpaceTime = 140;

/**
 * How long the tour waits before a key as it changes the `dev` script: before it deletes the
 * character at `index` of the ones that go, counted from the first deleted, or before it types the
 * character at `index` of `text`. Whole milliseconds, and the same at every run.
 */
export function keyTime(key: "erase" | "type", index: number, text = ""): number {
  if (key === "erase") return index === 0 ? 0 : index === 1 ? eraseRepeatDelay : eraseRepeatTime;
  const factor = typeKeyFactors[index % typeKeyFactors.length] ?? 1;
  return Math.round(typeKeyBase * factor) + (text[index - 1] === " " ? afterSpaceTime : 0);
}

/** The text of a `dev` script between the quotes of the file, which the tour deletes or types key by key. */
export const scriptKeys = (command: string) => devScriptJson(command).slice(1, -1);

const rootPackageJson = "package.json";
const shopFiles = "web/src/";
const noTour: TourState = {
  step: undefined,
  message: false,
  failed: false,
  pointer: undefined,
  ticks: noTicks,
};

/**
 * The guided tour of the editor window. Each step shows one message and waits for `next`. It shows
 * the project with nothing running, starts it under concurrently, changes the `dev` script to the
 * muxa command key by key, and starts muxa. A virtual visitor of the shop presses its links and
 * buttons while a runner runs the project, so the programs print. However the tour ends, muxa runs
 * the project after it.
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

  /**
   * The root `dev` script becomes `command` in the editor as a person changes it: the caret at its
   * end, a held Backspace for the old text, and a key for each character of the new one.
   */
  const retypeDevScript = (command: string, done: () => void) => {
    const text = stores.edits.text(rootPackageJson) ?? "";
    const place = devScriptPlace(text);
    if (!place) {
      done();
      return;
    }
    const before = text.slice(0, place.start + 1);
    const behind = text.slice(place.end - 1);
    const next = scriptKeys(command);
    let script = text.slice(place.start + 1, place.end - 1);
    const show = () => {
      stores.edits.setText(rootPackageJson, before + script + behind);
      stores.placeCaret(rootPackageJson, before.length + script.length);
    };
    const type = (index: number) => {
      if (index === next.length) {
        done();
        return;
      }
      after(keyTime("type", index, next), () => {
        script = next.slice(0, index + 1);
        show();
        type(index + 1);
      });
    };
    const erase = (index: number) => {
      if (script === "") {
        after(beats.afterErase, () => type(0));
        return;
      }
      after(keyTime("erase", index), () => {
        script = script.slice(0, -1);
        show();
        erase(index + 1);
      });
    };
    stores.placeCaret(rootPackageJson, before.length + script.length);
    after(beats.afterCaret, () => erase(0));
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
    if (!step?.failsOnce || state.failed || !refused || !programs.database) return;
    changeTo({ failed: true });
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
    // By the saved text: the tour can end while it types the new command into the editor
    if (readDevScript(stores.edits.savedText(rootPackageJson) ?? "") === concurrentlyCommand) {
      saveDevScript(firstCommandLine);
    }
    stores.runner.startMuxa();
  };

  const begin = (step: number, message: boolean) =>
    changeTo({ step, message, failed: false, ticks: noTicks });

  /** The step of concurrently: `bun run dev`, the shop in the preview, and the virtual visitor. */
  const startConcurrently = (step: number) => {
    clearWaiting();
    begin(step, true);
    after(beats.beforeConcurrently, () => {
      stores.runner.startConcurrently();
      after(beats.beforeShop, () => {
        // The terminal holds the lines of this page load from the start on, so it prints none
        stores.preview.reset();
        after(beats.beforeVisitor, visitor.start);
      });
    });
  };

  /** The step of the changed line: `Ctrl-C`, the muxa command typed into the file, and the save. */
  const switchToMuxa = (step: number) => {
    clearWaiting();
    visitor.stop();
    begin(step, false);
    stores.runner.interrupt();
    after(beats.afterInterrupt, () => {
      retypeDevScript(firstCommandLine, () => {
        after(beats.afterTyping, () => {
          saveDevScript(firstCommandLine);
          after(beats.afterSave, () => changeTo({ message: true }));
        });
      });
    });
  };

  /** The step of muxa: `bun run dev` at the prompt, the muxa screen, and the virtual visitor. */
  const runMuxa = (step: number) => {
    clearWaiting();
    begin(step, false);
    stores.runner.enter(runDevCommand);
    after(beats.afterEnter, () => {
      startMuxa();
      // The cart is empty again, so the same press fails as under concurrently
      stores.preview.reset();
      select(steps[step]?.tabName);
      changeTo({ message: true });
      after(beats.beforeVisitor, visitor.start);
    });
  };

  /** A step after those: its process is selected, and the virtual visitor only loads pages, or stops. */
  const showTab = (step: number) => {
    // The press came before the virtual visitor's first move
    const starts = waiting !== undefined;
    clearWaiting();
    select(steps[step]?.tabName);
    if (!steps[step]?.virtualVisitor) visitor.stop();
    else if (starts) visitor.start();
    else visitor.goOn();
    // A visitor that still shops presses no `+` from here on
    visitor.lookAround();
    begin(step, true);
  };

  return {
    steps,
    get: (): TourState => state,
    /**
     * Starts the tour from its first step, whatever it does now: the sample project as at the
     * visit, with concurrently in the `dev` script and nothing running, so the terminal waits at
     * its prompt and the preview reaches no site.
     */
    start() {
      halt();
      stores.reset();
      saveDevScript(concurrentlyCommand);
      stores.runner.openTerminal();
      stores.preview.reload();
      stores.openFile(rootPackageJson);
      state = noTour;
      changeTo({ step: 0, message: true });
      follow();
    },
    /** The button of the message box: the next step */
    next() {
      const { step, message } = state;
      if (step === undefined || !message || step + 1 >= steps.length) return;
      if (step === 0) startConcurrently(1);
      else if (step === 1) switchToMuxa(2);
      else if (step === 2) runMuxa(3);
      else showTab(step + 1);
    },
    /** Ends the tour: its close button, the Reset of the status bar. muxa runs the project after it. */
    end() {
      if (state.step === undefined) return;
      halt();
      // The terminal is there while concurrently runs, and while nothing does
      if (stores.runner.get().runner === "concurrently") {
        startMuxa();
        // A preview that reached no site in the first step shows the shop
        if (!stores.preview.get().served) stores.preview.reload();
      }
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

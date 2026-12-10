import { createCommandLine } from "../command-line";
import { createProjectRunner, streamLineText } from "../runners";
import { linkDevScript } from "../sample-project/dev-script-link";
import { createSampleProjectEdits } from "../sample-project/edits";
import { createPreview } from "../sample-project/preview";
import { resetSampleProject } from "../sample-project/reset";
import { createSimulatedScreen, rowText } from "../simulated-screen";
import { createTour } from "./tour";
import type { VisitorTarget } from "./virtual-visitor";

/** A clock that runs each timer when the test moves it to the timer's time. */
export function testClock() {
  let now = 0;
  let lastHandle = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => now,
    timer: {
      set(run: () => void, milliseconds: number) {
        lastHandle += 1;
        timers.set(lastHandle, { at: now + milliseconds, run });
        return lastHandle;
      },
      clear: (handle: unknown) => {
        timers.delete(handle as number);
      },
    },
    advance(milliseconds: number) {
      const end = now + milliseconds;
      for (;;) {
        const [due] = [...timers]
          .filter(([, { at }]) => at <= end)
          .sort(([a, first], [b, second]) => first.at - second.at || a - b);
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].run();
      }
      now = end;
    },
  };
}

/** The stores of a page, linked as the page links them, and a tour on them with a clock of the test's own. */
export function tourPage() {
  const clock = testClock();
  const edits = createSampleProjectEdits();
  const commandLine = createCommandLine();
  const screen = createSimulatedScreen();
  const runner = createProjectRunner({ screen, now: clock.now });
  const preview = createPreview({
    running: runner.running,
    print: runner.print,
    firstPagePrinted: true,
  });
  // The component of the screen does this in the page
  commandLine.subscribe(() =>
    screen.dispatch({ type: "run", processes: commandLine.get().started.processes }),
  );
  linkDevScript(commandLine, edits);
  // The first frame of the screen holds the lines of the first page
  preview.firstPageLoaded();

  const stores = { edits, commandLine, preview, screen, runner };
  const openedFiles: string[] = [];
  const presses: VisitorTarget[] = [];
  const carets: number[] = [];
  const compileListeners = new Set<(path: string, compiled: boolean) => void>();
  const get = (path: string) => {
    preview.fetch(path).catch(() => undefined);
  };
  const tour = createTour({
    stores: {
      reset: () => resetSampleProject(stores),
      runner,
      edits,
      preview,
      screen,
      // No test runs in a browser, so a press is the page load and the requests the shop's script sends for it
      pressInShop(target) {
        presses.push(target);
        if (target.type === "add") {
          const init = { method: "POST", body: JSON.stringify({ id: target.productId }) };
          preview.fetch("/api/cart", init).catch(() => undefined);
          return;
        }
        preview.open(target.type === "back" ? "/" : `/products/${target.productId}`);
        get(target.type === "back" ? "/api/products" : `/api/products/${target.productId}`);
        get("/api/cart");
      },
      openFile: (path) => openedFiles.push(path),
      placeCaret: (_path, offset) => carets.push(offset),
      subscribeCompiles(listener) {
        compileListeners.add(listener);
        return () => compileListeners.delete(listener);
      },
    },
    timer: clock.timer,
  });

  return {
    ...stores,
    stores,
    tour,
    clock,
    openedFiles,
    presses,
    /** The places in `package.json` the tour put the editor's caret at, in their order */
    carets,
    /** The shop is compiled after a save of this file */
    compiled(path: string, compiles: boolean) {
      for (const listener of compileListeners) listener(path, compiles);
    },
    /** The lines of concurrently's terminal, as text */
    stream: () => (runner.get().stream?.lines ?? []).map(streamLineText),
    /** The output of a process of the muxa screen, as text */
    output: (tabName: string) =>
      (screen.get().processes.find((process) => process.tabName === tabName)?.output ?? []).map(
        rowText,
      ),
    selected: () => screen.get().processes[screen.get().selected]?.tabName,
  };
}

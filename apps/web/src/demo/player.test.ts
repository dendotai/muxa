import { describe, expect, it, vi } from "vitest";
import { createCommandLine } from "../command-line";
import { buildTimeApp } from "../sample-project/build-time-app.gen";
import { createSampleProjectEdits } from "../sample-project/edits";
import { createLiveApp } from "../sample-project/live-app";
import { createLiveShop } from "../sample-project/live-shop";
import { createPreview } from "../sample-project/preview";
import { isFirstSampleProject, resetSampleProject } from "../sample-project/reset";
import { loadApp } from "../sample-project/run-app";
import { createSimulatedScreen, processCounts, rowText, running } from "../simulated-screen";
import { actPause, createDemoPlayer, stepPause, typingPause } from "./player";
import { demoSteps } from "./steps";

const headerPath = "web/src/components/Header.tsx";
const typedTitle = "<strong>Shop, edited live</strong>";

/** A clock that runs each timer when the test moves it to the timer's time. */
function testClock() {
  let now = 0;
  let lastHandle = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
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
    waiting: () => timers.size,
  };
}

/** The stores of a page with the shop as the build made it, and a demo that plays on them. */
function page({ reducedMotion = false } = {}) {
  const edits = createSampleProjectEdits();
  const commandLine = createCommandLine();
  const screen = createSimulatedScreen();
  const preview = createPreview({
    running: () => running(screen.get()),
    print: (lines) => screen.dispatch({ type: "print", lines }),
    firstPagePrinted: true,
  });
  const liveShop = createLiveShop({ edits, preview, screen });
  const first = loadApp(buildTimeApp.script, liveShop.runtime);
  if ("error" in first) throw new Error(first.error.message);
  const liveApp = createLiveApp({
    preview,
    first,
    webRuns: liveShop.webRuns,
    onError: liveShop.onRuntimeError,
  });
  liveShop.followSaves(liveApp);
  // The first frame of the screen holds the lines of the first page
  preview.firstPageLoaded();

  const stores = { edits, commandLine, preview, screen };
  const openedFiles: string[] = [];
  const clock = testClock();
  const demo = createDemoPlayer({
    steps: demoSteps,
    stores: {
      reset: () => resetSampleProject(stores),
      preview,
      // No test runs in a browser, so the press is the request the shop's script sends for it
      pressAddToCart: (id) => {
        const init = { method: "POST", body: JSON.stringify({ id }) };
        preview.fetch("/api/cart", init).catch(() => undefined);
      },
      screen,
      edits,
      openFile: (path) => openedFiles.push(path),
    },
    timer: clock.timer,
    reducedMotion: () => reducedMotion,
  });
  const firstLineCounts = screen.get().processes.map(({ output }) => output.length);
  /** The lines a process printed since the first frame, by its place in the list */
  const printed = (index: number) =>
    (screen.get().processes[index]?.output ?? []).map(rowText).slice(firstLineCounts[index]);
  const selected = () => screen.get().processes[screen.get().selected]?.tabName;
  /** Runs the steps up to this one of the list, by hand */
  const runTo = (step: number) => {
    demo.play();
    while ((demo.get().step ?? step) < step) demo.next();
  };
  return { ...stores, stores, demo, clock, openedFiles, printed, selected, runTo, liveApp, first };
}

const api = 0;
const web = 1;
const timeOf = (step: number) =>
  (demoSteps[step]?.acts ?? []).reduce(
    (time, act) =>
      time + actPause + (act.type === "type" ? (act.text.length - 1) * typingPause : 0),
    stepPause,
  );

describe("each step of the demo", () => {
  it("starts from the sample project as the page first showed it", () => {
    const { demo, stores, edits, screen, runTo } = page({ reducedMotion: true });
    edits.setText(headerPath, "changed");
    screen.dispatch({ type: "stop" });
    runTo(0);
    expect(demo.get()).toEqual({ step: 0, byHand: true });
    expect(isFirstSampleProject(stores)).toBe(true);
  });

  it("opens the mug's page, and the web server prints the page load", () => {
    const { preview, printed, runTo } = page({ reducedMotion: true });
    runTo(1);
    expect(preview.get().history).toEqual(["/", "/products/mug"]);
    expect(printed(web)).toEqual([expect.stringMatching(/^GET \/products\/mug 200 in \d+ms$/)]);
  });

  it("goes back to the list while the database runs, then selects db and stops it", () => {
    const { screen, preview, printed, selected, runTo } = page({ reducedMotion: true });
    runTo(2);
    expect(preview.get().history).toEqual(["/"]);
    expect(printed(web).at(-1)).toMatch(/^GET \/ 200 in \d+ms$/);
    expect(selected()).toBe("db");
    expect(running(screen.get())).toEqual({ api: true, web: true, database: false });
    expect(processCounts(screen.get())).toEqual({ running: 2, stopped: 1 });
  });

  it("adds the mug, and the api prints why it cannot", async () => {
    const { preview, printed, selected, runTo } = page({ reducedMotion: true });
    runTo(3);
    await preview.idle();
    expect(printed(api).slice(-2)).toEqual([
      "error  connect ECONNREFUSED 127.0.0.1:5432",
      "POST /api/cart 500",
    ]);
    expect(selected()).toBe("api:dev");
  });

  it("starts db again and adds the mug, and the cart holds it", async () => {
    const { preview, screen, printed, selected, runTo } = page({ reducedMotion: true });
    runTo(4);
    await preview.idle();
    expect(running(screen.get()).database).toBe(true);
    expect(printed(api).at(-1)).toBe("POST /api/cart 201");
    expect(selected()).toBe("api:dev");
    const cart = await (await preview.fetch("/api/cart")).json();
    expect(cart).toEqual([{ id: "mug", name: "Mug", price: "12.00", quantity: 1 }]);
  });

  it("opens the header's file, types into it and saves it, and the web server prints the hot reload", async () => {
    const { edits, openedFiles, printed, selected, liveApp, first, runTo } = page({
      reducedMotion: true,
    });
    runTo(5);
    expect(openedFiles).toEqual([headerPath]);
    expect(edits.savedText(headerPath)).toContain(typedTitle);
    expect(edits.isUnsaved(headerPath)).toBe(false);
    expect(selected()).toBe("web:dev");
    await vi.waitFor(() =>
      expect(printed(web).at(-1)).toBe("[vite] (client) hmr update /src/components/Header.tsx"),
    );
    expect(liveApp.get().app).not.toBe(first);
  });

  it("ends with a step that changes nothing", () => {
    const { demo, screen, edits, runTo } = page({ reducedMotion: true });
    runTo(5);
    const before = { screen: screen.get(), text: edits.text(headerPath) };
    demo.next();
    expect(demo.get()).toEqual({ step: 6, byHand: true });
    expect({ screen: screen.get(), text: edits.text(headerPath) }).toEqual(before);
    expect(demoSteps.map(({ caption }) => caption).at(-1)).toBe(
      "Now you try. Everything here reacts.",
    );
  });
});

describe("a demo that plays by itself", () => {
  it("shows a caption first, runs each act half a second after the last, and goes on 1.8 s after the step's last act", () => {
    const { demo, clock, screen, preview } = page();
    screen.dispatch({ type: "stop" });
    demo.play();
    expect(demo.get()).toEqual({ step: 0, byHand: false });
    expect(running(screen.get()).api).toBe(false);
    clock.advance(actPause);
    expect(running(screen.get()).api).toBe(true);
    clock.advance(stepPause - 1);
    expect(demo.get().step).toBe(0);
    clock.advance(1);
    expect(demo.get().step).toBe(1);
    expect(preview.get().history).toEqual(["/"]);
    clock.advance(actPause);
    expect(preview.get().history).toEqual(["/", "/products/mug"]);
  });

  it("types a character each 60 ms, and saves nothing before its save", () => {
    const { demo, clock, edits } = page();
    demo.play();
    clock.advance([0, 1, 2, 3, 4].reduce((time, step) => time + timeOf(step), 0));
    expect(demo.get().step).toBe(5);
    // The file opens, then the first character is typed
    clock.advance(2 * actPause);
    expect(edits.text(headerPath)).toContain("<strong>Shop,</strong>");
    clock.advance(typingPause);
    expect(edits.text(headerPath)).toContain("<strong>Shop, </strong>");
    clock.advance(typingPause);
    expect(edits.text(headerPath)).toContain("<strong>Shop, e</strong>");
    clock.advance(10 * typingPause);
    expect(edits.text(headerPath)).toContain(typedTitle);
    expect(edits.isUnsaved(headerPath)).toBe(true);
    clock.advance(2 * actPause);
    expect(edits.isUnsaved(headerPath)).toBe(false);
  });

  it("ends by itself after its last caption, and leaves the sample project as its steps made it", () => {
    const { demo, clock, edits, screen } = page();
    demo.play();
    clock.advance(demoSteps.reduce((time, _, step) => time + timeOf(step), 0) - 1);
    expect(demo.get().step).toBe(demoSteps.length - 1);
    clock.advance(1);
    expect(demo.get()).toEqual({ step: undefined, byHand: false });
    expect(clock.waiting()).toBe(0);
    expect(edits.savedText(headerPath)).toContain(typedTitle);
    expect(processCounts(screen.get())).toEqual({ running: 3, stopped: 0 });
  });

  it("takes no step by hand", () => {
    const { demo } = page();
    demo.play();
    demo.next();
    expect(demo.get().step).toBe(0);
  });
});

describe("a stop", () => {
  it.each(demoSteps.map((_, step) => step))(
    "in step %i leaves every store as it is and runs no later act",
    (step) => {
      const { demo, clock, edits, screen, preview } = page();
      demo.play();
      clock.advance(
        demoSteps.slice(0, step).reduce((time, _, before) => time + timeOf(before), 0) + actPause,
      );
      expect(demo.get().step).toBe(step);
      const read = () => ({
        screen: screen.get(),
        preview: preview.get(),
        text: edits.text(headerPath),
        saved: edits.savedText(headerPath),
      });
      const before = read();
      demo.stop();
      expect(demo.get()).toEqual({ step: undefined, byHand: false });
      expect(clock.waiting()).toBe(0);
      clock.advance(60_000);
      expect(read()).toEqual(before);
    },
  );

  it("in the middle of the typing leaves the typed characters unsaved", () => {
    const { demo, clock, edits } = page();
    demo.play();
    clock.advance([0, 1, 2, 3, 4].reduce((time, step) => time + timeOf(step), 0));
    clock.advance(2 * actPause + 3 * typingPause);
    demo.stop();
    clock.advance(60_000);
    expect(edits.text(headerPath)).toContain("<strong>Shop, ed</strong>");
    expect(edits.isUnsaved(headerPath)).toBe(true);
  });

  it("tells its listeners, and a new play starts from the first step", () => {
    const { demo, clock, stores } = page();
    const listener = vi.fn();
    demo.subscribe(listener);
    demo.play();
    clock.advance(timeOf(0) + timeOf(1) + timeOf(2));
    demo.stop();
    expect(listener).toHaveBeenCalledTimes(5);
    expect(isFirstSampleProject(stores)).toBe(false);
    demo.play();
    clock.advance(actPause);
    expect(demo.get().step).toBe(0);
    expect(isFirstSampleProject(stores)).toBe(true);
  });
});

describe("a demo with reduced motion", () => {
  it("runs its first step at once and waits for a visitor's Next", () => {
    const { demo, clock, preview } = page({ reducedMotion: true });
    demo.play();
    expect(demo.get()).toEqual({ step: 0, byHand: true });
    expect(clock.waiting()).toBe(0);
    clock.advance(60_000);
    expect(demo.get().step).toBe(0);
    demo.next();
    expect(demo.get().step).toBe(1);
    expect(preview.get().history).toEqual(["/", "/products/mug"]);
  });

  it("types the whole text at once", () => {
    const { edits, clock, runTo } = page({ reducedMotion: true });
    runTo(5);
    expect(clock.waiting()).toBe(0);
    expect(edits.savedText(headerPath)).toContain(typedTitle);
  });

  it("stays on its last step until it is stopped", () => {
    const { demo, runTo } = page({ reducedMotion: true });
    runTo(6);
    demo.next();
    expect(demo.get()).toEqual({ step: 6, byHand: true });
    demo.stop();
    expect(demo.get()).toEqual({ step: undefined, byHand: false });
  });
});

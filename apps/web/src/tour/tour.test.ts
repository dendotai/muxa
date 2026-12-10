import { describe, expect, it } from "vitest";
import { firstCommandLine } from "../command-line";
import { concurrentlyCommand } from "../runners";
import { readDevScript } from "../sample-project/dev-script";
import { isFirstSampleProject } from "../sample-project/reset";
import { processCounts } from "../simulated-screen";
import { tourSteps } from "./steps";
import { tourPage } from "./test-page";
import { noTicks } from "./things-to-try";
import { messageDelay, switchPause } from "./tour";
import { cartPause, lookAroundEvery, moveTime, restTime, visitorPause } from "./virtual-visitor";

const act = moveTime + restTime;
/** One round of the virtual visitor: the product's page, the list, and `+` with its pause. */
const round = 3 * act + cartPause;
/** From the start of the visitor to its fourth press on `+`, which fails. */
const untilFailure = 3 * round + 2 * act + moveTime;
const untilMessage = untilFailure + messageDelay;
const untilMuxa = 3 * switchPause;

const refusedByDatabase = [
  'ERROR:  new row for relation "cart_items" violates check constraint "cart_items_quantity_check"',
  "DETAIL:  Failing row contains (mug, 4).",
  "STATEMENT:  UPDATE cart_items SET quantity = quantity + 1 WHERE product_id = $1 RETURNING quantity",
];
const adds = (lines: string[]) => lines.filter((line) => line.includes("POST /api/cart"));
const devScript = (edits: ReturnType<typeof tourPage>["edits"]) =>
  readDevScript(edits.savedText("package.json") ?? "");

/** A page whose tour stands at this step, with its message shown. */
function pageAt(step: number) {
  const page = tourPage();
  page.tour.start();
  page.clock.advance(untilMessage);
  if (step >= 1) {
    page.tour.next();
    page.clock.advance(untilMuxa + untilMessage);
  }
  for (let at = 1; at < step; at++) page.tour.next();
  return page;
}

describe("the first step of the tour", () => {
  it("puts the project under concurrently at the press, with package.json open and the command line as it was", () => {
    const { tour, runner, edits, commandLine, openedFiles, stream } = tourPage();
    tour.start();
    expect(tour.get()).toMatchObject({ step: 0, message: false });
    expect(runner.get().runner).toBe("concurrently");
    expect(devScript(edits)).toBe(concurrentlyCommand);
    expect(edits.isUnsaved("package.json")).toBe(false);
    expect(commandLine.get().text).toBe(firstCommandLine);
    expect(openedFiles).toEqual(["package.json"]);
    expect(stream()[0]).toBe("$ bun run dev");
    expect(runner.running()).toEqual({ api: true, web: true, database: true });
  });

  it("starts from the sample project as the page first showed it", () => {
    const { tour, edits, screen, preview } = tourPage();
    edits.writeFile("web/src/App.tsx", "export const App = () => null;");
    screen.dispatch({ type: "stop" });
    preview.open("/cart");
    tour.start();
    expect(edits.isModified("web/src/App.tsx")).toBe(false);
    expect(processCounts(screen.get())).toEqual({ running: 3, stopped: 0 });
    expect(preview.get().history).toEqual(["/"]);
  });

  it("presses the shop's links and +, and the fourth + fails into the one stream", () => {
    const { tour, clock, presses, stream } = tourPage();
    tour.start();
    const startLineCount = stream().length;
    clock.advance(untilFailure - 1);
    expect(adds(stream())).toHaveLength(3);
    clock.advance(1);
    expect(presses.slice(0, 4).map(({ type }) => type)).toEqual([
      "product",
      "back",
      "add",
      "product",
    ]);
    expect(presses.filter(({ type }) => type === "add")).toHaveLength(4);
    expect(adds(stream())).toEqual([
      "[api] POST /api/cart 201",
      "[api] POST /api/cart 201",
      "[api] POST /api/cart 201",
      "[api] POST /api/cart 500",
    ]);
    const printed = stream().slice(startLineCount);
    expect(printed.slice(0, 3)).toEqual([
      expect.stringMatching(/^\[web\] GET \/products\/mug 200 in \d+ms$/),
      "[api] GET /api/products/mug 200",
      "[api] GET /api/cart 200",
    ]);
    // The database's lines carry what docker compose and Postgres print before a line
    const database = printed.filter((line) => line.startsWith("[db]"));
    expect(database).toHaveLength(3);
    database.forEach((line, at) => {
      expect(line).toMatch(/^\[db\] postgres-1 {2}\| 2026-01-31 09:30:\d\d\.\d{3} UTC \[72\] /);
      expect(line.endsWith(refusedByDatabase[at] ?? "?")).toBe(true);
    });
    expect(printed.at(-1)).toBe("[api] POST /api/cart 500");
    expect(printed.filter((line) => line.startsWith("[api]     at "))).toHaveLength(5);
  });

  it("shows its message once the failed request has printed, and waits for the press", () => {
    const { tour, clock } = tourPage();
    tour.start();
    clock.advance(untilFailure);
    expect(tour.get().message).toBe(false);
    // A press on the button of a message that does not show yet does nothing
    tour.next();
    expect(tour.get().step).toBe(0);
    clock.advance(messageDelay);
    expect(tour.get()).toMatchObject({ step: 0, message: true });
    clock.advance(60_000);
    expect(tour.get()).toMatchObject({ step: 0, message: true });
  });

  it("goes on with page loads only after the failure, one act every 2.5 s", () => {
    const { tour, clock, presses, stream } = pageAt(0);
    const before = presses.length;
    clock.advance(4 * lookAroundEvery);
    const later = presses.slice(before).map(({ type }) => type);
    expect(later).toHaveLength(4);
    expect(later).not.toContain("add");
    expect(adds(stream())).toHaveLength(4);
    expect(tour.get().pointer).toBeDefined();
  });
});

describe("the virtual visitor's pointer", () => {
  it("moves to its target for half a second, presses it, and moves on", () => {
    const { tour, clock, presses } = tourPage();
    tour.start();
    const product = { type: "product", productId: "mug" };
    expect(tour.get().pointer).toEqual({ target: product, pressed: false });
    clock.advance(moveTime - 1);
    expect(presses).toEqual([]);
    clock.advance(1);
    expect(tour.get().pointer).toEqual({ target: product, pressed: true });
    expect(presses).toEqual([product]);
    clock.advance(restTime);
    expect(tour.get().pointer).toEqual({ target: { type: "back" }, pressed: false });
  });

  it("waits 5 s after a press or a key of the real visitor, and the tour goes on", () => {
    const { tour, clock, presses } = tourPage();
    tour.start();
    clock.advance(moveTime + 100);
    tour.visitorInput();
    clock.advance(visitorPause - 1);
    expect(presses).toHaveLength(1);
    expect(tour.get().step).toBe(0);
    clock.advance(1 + moveTime);
    expect(presses.map(({ type }) => type)).toEqual(["product", "back"]);
    clock.advance(untilMessage);
    expect(tour.get()).toMatchObject({ step: 0, message: true });
  });

  it("leaves a page the real visitor opened by its link back to the list", () => {
    const { tour, clock, preview, presses } = tourPage();
    tour.start();
    clock.advance(act + moveTime);
    // The list again, where the next press would be the one on +
    preview.open("/cart");
    clock.advance(act);
    expect(presses.map(({ type }) => type)).toEqual(["product", "back", "back"]);
  });
});

describe("the second step of the tour", () => {
  it("stops concurrently, saves the muxa command and starts muxa, one act after the other", () => {
    const { tour, clock, runner, edits, stream, selected, preview, screen } = pageAt(0);
    tour.next();
    expect(tour.get()).toMatchObject({ step: 1, message: false, pointer: undefined });
    expect(stream().at(-1)).toBe("^C");
    expect(runner.get().stream?.prompt).toBe(true);
    expect(runner.running()).toEqual({ api: false, web: false, database: false });
    expect(devScript(edits)).toBe(concurrentlyCommand);

    clock.advance(switchPause);
    expect(devScript(edits)).toBe(firstCommandLine.replaceAll('"', "'"));
    expect(edits.isModified("package.json")).toBe(false);
    expect(runner.get().runner).toBe("concurrently");

    clock.advance(switchPause);
    expect(stream().slice(-2)).toEqual(["^C", "$ bun run dev"]);

    clock.advance(switchPause);
    expect(runner.get()).toEqual({ runner: "muxa" });
    expect(selected()).toBe("api:dev");
    expect(processCounts(screen.get())).toEqual({ running: 3, stopped: 0 });
    // The cart is empty again
    expect(preview.isFirst()).toBe(true);
    expect(tour.get().pointer).toBeDefined();
  });

  it("fails the fourth + under muxa too, and each tab holds its own program's lines", () => {
    const { tour, clock, output } = pageAt(0);
    tour.next();
    clock.advance(untilMuxa);
    const firstApiLineCount = output("api:dev").length;
    clock.advance(untilFailure);
    expect(tour.get().message).toBe(false);
    const api = output("api:dev").slice(firstApiLineCount);
    expect(adds(api)).toEqual([
      "POST /api/cart 201",
      "POST /api/cart 201",
      "POST /api/cart 201",
      "POST /api/cart 500",
    ]);
    // The failed request and its error, with nothing between
    expect(api.slice(-7)).toEqual([
      'error  error: new row for relation "cart_items" violates check constraint "cart_items_quantity_check"',
      "    at /home/dev/shop/node_modules/pg-pool/index.js:45:11",
      "    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)",
      "    at async rows (/home/dev/shop/api/src/server.ts:9:11)",
      "    at async answer (/home/dev/shop/api/src/server.ts:35:22)",
      "    at async Server.<anonymous> (/home/dev/shop/api/src/server.ts:71:22)",
      "POST /api/cart 500",
    ]);
    expect(output("db").slice(-3)).toEqual(refusedByDatabase);
    expect(output("web:dev").at(-1)).toMatch(/^GET \/ 200 in \d+ms$/);
    clock.advance(messageDelay);
    expect(tour.get()).toMatchObject({ step: 1, message: true });
  });
});

describe("the steps of the tabs", () => {
  it("select web:dev and then db at a press, each with its message at once", () => {
    const { tour, selected } = pageAt(1);
    expect(selected()).toBe("api:dev");
    tour.next();
    expect(tour.get()).toMatchObject({ step: 2, message: true });
    expect(selected()).toBe("web:dev");
    tour.next();
    expect(tour.get()).toMatchObject({ step: 3, message: true });
    expect(selected()).toBe("db");
  });

  it("find the failed request still at the end of api's tab, however long the second step waited", () => {
    const { tour, clock, output, presses } = pageAt(1);
    const pointer = tour.get().pointer;
    const pressed = presses.length;
    const api = output("api:dev");
    clock.advance(60_000);
    // A press or a key of the real visitor wakes no visitor that rests
    tour.visitorInput();
    clock.advance(60_000);
    expect(presses).toHaveLength(pressed);
    expect(output("api:dev")).toEqual(api);
    expect(api.at(-1)).toBe("POST /api/cart 500");
    expect(tour.get().pointer).toEqual(pointer);
    expect(pointer).toEqual({ target: { type: "add", productId: "mug" }, pressed: true });
  });

  it("keep the virtual visitor loading pages, so web prints on", () => {
    const { tour, clock, output } = pageAt(2);
    const before = output("web:dev").length;
    clock.advance(2 * lookAroundEvery);
    expect(output("web:dev").length).toBe(before + 2);
    expect(tour.get().pointer).toBeDefined();
  });
});

describe("the last step of the tour", () => {
  it("stops the virtual visitor, and its pointer goes", () => {
    const { tour, clock, presses } = pageAt(4);
    expect(tour.get()).toMatchObject({
      step: 4,
      message: true,
      pointer: undefined,
      ticks: noTicks,
    });
    const before = presses.length;
    clock.advance(60_000);
    expect(presses).toHaveLength(before);
    // The last step has no next one
    tour.next();
    expect(tour.get().step).toBe(tourSteps.length - 1);
  });

  it("ticks a save of a shop's file that compiles", () => {
    const { tour, compiled } = pageAt(4);
    compiled("web/src/components/Header.tsx", false);
    expect(tour.get().ticks["save-shop-file"]).toBe(false);
    compiled("web/src/components/Header.tsx", true);
    expect(tour.get().ticks["save-shop-file"]).toBe(true);
  });

  it("ticks a request sent while the database is stopped, and then the database that runs again", async () => {
    const { tour, screen, preview } = pageAt(4);
    const add = () =>
      preview.fetch("/api/cart", { method: "POST", body: JSON.stringify({ id: "notebook" }) });
    await add();
    screen.dispatch({ type: "select", index: 2 });
    screen.dispatch({ type: "restart" });
    expect(tour.get().ticks).toEqual(noTicks);
    screen.dispatch({ type: "stop" });
    await add();
    expect(tour.get().ticks).toMatchObject({
      "request-without-database": true,
      "restart-database": false,
    });
    screen.dispatch({ type: "restart" });
    expect(tour.get().ticks["restart-database"]).toBe(true);
  });

  it("ticks a copy of a selection in copy mode, and not copy mode left with no copy", () => {
    const { tour, screen } = pageAt(4);
    screen.dispatch({ type: "enter-copy-mode" });
    screen.dispatch({ type: "copy-selection" });
    expect(tour.get().ticks["copy-output"]).toBe(false);
    screen.dispatch({ type: "enter-copy-mode" });
    screen.dispatch({ type: "start-selection" });
    screen.dispatch({ type: "copy-selection" });
    expect(tour.get().ticks["copy-output"]).toBe(true);
  });

  it("ticks nothing in an earlier step", () => {
    const { tour, compiled } = pageAt(3);
    compiled("web/src/components/Header.tsx", true);
    expect(tour.get().ticks).toEqual(noTicks);
  });
});

describe("the end of the tour", () => {
  it("leaves the project under muxa when it ends under concurrently", () => {
    const { tour, clock, runner, edits, stores, presses, commandLine } = tourPage();
    tour.start();
    clock.advance(act);
    tour.end();
    expect(tour.get()).toEqual({
      step: undefined,
      message: false,
      pointer: undefined,
      ticks: noTicks,
    });
    expect(runner.get()).toEqual({ runner: "muxa" });
    expect(devScript(edits)).toBe(firstCommandLine.replaceAll('"', "'"));
    expect(edits.isUnsaved("package.json")).toBe(false);
    expect(commandLine.get().text).toBe(firstCommandLine);
    expect(isFirstSampleProject(stores)).toBe(false);
    expect(edits.isModified("package.json")).toBe(false);
    const before = presses.length;
    clock.advance(60_000);
    expect(presses).toHaveLength(before);
  });

  it("leaves the project under muxa when it ends in the middle of the switch", () => {
    for (const pauses of [0, 1, 2]) {
      const { tour, clock, runner, edits } = pageAt(0);
      tour.next();
      clock.advance(pauses * switchPause);
      tour.end();
      expect(runner.get()).toEqual({ runner: "muxa" });
      expect(devScript(edits)).toBe(firstCommandLine.replaceAll('"', "'"));
      clock.advance(60_000);
      expect(tour.get().step).toBeUndefined();
    }
  });

  it("keeps muxa as it is when it ends in a later step", () => {
    const { tour, screen, selected } = pageAt(3);
    const before = screen.get();
    tour.end();
    expect(tour.get().step).toBeUndefined();
    expect(screen.get()).toBe(before);
    expect(selected()).toBe("db");
  });

  it("starts again from the first step at another press on Show me", () => {
    const { tour, runner, stream } = pageAt(2);
    tour.start();
    expect(tour.get()).toMatchObject({ step: 0, message: false });
    expect(runner.get().runner).toBe("concurrently");
    expect(stream()).toHaveLength(15);
  });
});

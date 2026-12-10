import { describe, expect, it } from "vitest";
import { firstCommandLine } from "../command-line";
import { concurrentlyCommand } from "../runners";
import { readDevScript } from "../sample-project/dev-script";
import { isFirstSampleProject } from "../sample-project/reset";
import { processCounts } from "../simulated-screen";
import { tourSteps } from "./steps";
import { tourPage } from "./test-page";
import { noTicks } from "./things-to-try";
import {
  afterSpaceTime,
  beats,
  eraseRepeatDelay,
  eraseRepeatTime,
  keyTime,
  scriptKeys,
  typeKeyBase,
  typeKeyFactors,
} from "./tour";
import {
  cartPause,
  holdTime,
  lookAroundEvery,
  moveTime,
  restTime,
  visitorPause,
} from "./virtual-visitor";

/** From the start of a move to its press: the move, and the stand on the target. */
const untilPress = moveTime + holdTime;

const act = untilPress + restTime;
/** One round of the virtual visitor: the product's page, the list, and `+` with its pause. */
const round = 3 * act + cartPause;
/** From the start of the visitor to its fourth press on `+`, which fails. */
const untilFailure = 3 * round + 2 * act + untilPress;
/** From the press on the first step's button to the virtual visitor's first move. */
const untilShopping = beats.beforeConcurrently + beats.beforeShop + beats.beforeVisitor;

const oldKeys = scriptKeys(concurrentlyCommand);
const newKeys = scriptKeys(firstCommandLine);
const sum = (count: number, time: (index: number) => number) =>
  Array.from({ length: count }, (_, index) => time(index)).reduce((a, b) => a + b, 0);
/** From the first deleted character to the last, and from the first wait of the typing to the last character. */
const eraseTime = sum(oldKeys.length, (index) => keyTime("erase", index));
const typeTime = sum(newKeys.length, (index) => keyTime("type", index, newKeys));
/** From the press on "Switch to muxa" to the moment before the first character goes. */
const untilErase = beats.afterInterrupt + beats.afterCaret;
const untilTyping = untilErase + eraseTime + beats.afterErase;
const untilSave = untilTyping + typeTime + beats.afterTyping;
/** From that press to the message of the third step. */
const untilChanged = untilSave + beats.afterSave;

const refusedByDatabase = [
  'ERROR:  new row for relation "cart_items" violates check constraint "cart_items_quantity_check"',
  "DETAIL:  Failing row contains (mug, 4).",
  "STATEMENT:  UPDATE cart_items SET quantity = quantity + 1 WHERE product_id = $1 RETURNING quantity",
];
const adds = (lines: string[]) => lines.filter((line) => line.includes("POST /api/cart"));
const devScript = (edits: ReturnType<typeof tourPage>["edits"]) =>
  readDevScript(edits.savedText("package.json") ?? "");
/** The `dev` script as the editor shows it, saved or not. */
const shownDevScript = (edits: ReturnType<typeof tourPage>["edits"]) =>
  readDevScript(edits.text("package.json") ?? "");
const muxaScript = firstCommandLine.replaceAll('"', "'");
const noTour = {
  step: undefined,
  message: false,
  failed: false,
  pointer: undefined,
  ticks: noTicks,
};

/** A page whose tour stands at this step, with its message shown, and after the failure in a step that has one. */
function pageAt(step: number) {
  const page = tourPage();
  page.tour.start();
  if (step >= 1) {
    page.tour.next();
    page.clock.advance(untilShopping + untilFailure);
  }
  if (step >= 2) {
    page.tour.next();
    page.clock.advance(untilChanged);
  }
  if (step >= 3) {
    page.tour.next();
    page.clock.advance(beats.afterEnter + beats.beforeVisitor + untilFailure);
  }
  for (let at = 3; at < step; at++) page.tour.next();
  return page;
}

describe("the steps", () => {
  it("are seven, each with a button but the last", () => {
    expect(tourSteps.map(({ title, button }) => [title, button])).toEqual([
      ["The project", "Start them with concurrently"],
      ["Using concurrently", "Switch to muxa"],
      ["One line changed", "Run it"],
      ["Using muxa", "Next: web"],
      ["The web tab", "Next: db"],
      ["The db tab", "Finish"],
      ["Your turn", undefined],
    ]);
  });
});

describe("the first step of the tour", () => {
  it("shows the project with concurrently in its dev script and nothing running", () => {
    const { tour, clock, runner, edits, commandLine, openedFiles, stream, preview, presses } =
      tourPage();
    tour.start();
    expect(tour.get()).toEqual({ ...noTour, step: 0, message: true });
    expect(devScript(edits)).toBe(concurrentlyCommand);
    expect(edits.isUnsaved("package.json")).toBe(false);
    expect(commandLine.get().text).toBe(firstCommandLine);
    expect(openedFiles).toEqual(["package.json"]);
    // The terminal with a prompt alone
    expect(runner.get()).toEqual({ runner: "concurrently", stream: { lines: [], prompt: true } });
    expect(runner.running()).toEqual({ api: false, web: false, database: false });
    // The page a browser shows with no server
    expect(preview.get()).toMatchObject({ history: ["/"], served: false });
    clock.advance(60_000);
    expect(tour.get()).toEqual({ ...noTour, step: 0, message: true });
    expect(stream()).toEqual([]);
    expect(presses).toEqual([]);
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
});

describe("the step of concurrently", () => {
  it("shows its message at the press, and then starts concurrently, the shop and the virtual visitor, one after the other", () => {
    const { tour, clock, runner, stream, preview, presses } = pageAt(0);
    tour.next();
    expect(tour.get()).toEqual({ ...noTour, step: 1, message: true });
    clock.advance(beats.beforeConcurrently - 1);
    expect(stream()).toEqual([]);
    expect(runner.running().web).toBe(false);

    clock.advance(1);
    expect(stream()).toHaveLength(15);
    expect(stream()[0]).toBe("$ bun run dev");
    expect(runner.get().stream?.prompt).toBe(false);
    expect(runner.running()).toEqual({ api: true, web: true, database: true });
    expect(preview.get().served).toBe(false);

    clock.advance(beats.beforeShop - 1);
    expect(preview.get().served).toBe(false);
    clock.advance(1);
    expect(preview.get().served).toBe(true);
    expect(preview.isFirst()).toBe(true);
    // The terminal holds the lines of that page load already
    expect(stream()).toHaveLength(15);

    clock.advance(beats.beforeVisitor - 1);
    expect(tour.get().pointer).toBeUndefined();
    clock.advance(1);
    expect(tour.get().pointer).toEqual({
      target: { type: "product", productId: "mug" },
      pressed: false,
    });
    expect(presses).toEqual([]);
  });

  it("presses the shop's links and +, and the fourth + fails into the one stream", () => {
    const { tour, clock, presses, stream } = pageAt(0);
    tour.next();
    clock.advance(untilShopping);
    const startLineCount = stream().length;
    clock.advance(untilFailure - 1);
    expect(adds(stream())).toHaveLength(3);
    expect(tour.get().failed).toBe(false);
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
    // The message tells of the failure from the moment it printed, and waits for the press on its button
    expect(tour.get()).toMatchObject({ step: 1, message: true, failed: true });
    clock.advance(60_000);
    expect(tour.get()).toMatchObject({ step: 1, message: true, failed: true });
  });

  it("goes on with page loads only after the failure, one act every 2.5 s", () => {
    const { tour, clock, presses, stream } = pageAt(1);
    const before = presses.length;
    clock.advance(4 * lookAroundEvery);
    const later = presses.slice(before).map(({ type }) => type);
    expect(later).toHaveLength(4);
    expect(later).not.toContain("add");
    expect(adds(stream())).toHaveLength(4);
    expect(tour.get().pointer).toBeDefined();
  });

  it("goes on to the changed line at a press that comes before concurrently has started", () => {
    const { tour, clock, runner, edits, stream } = pageAt(0);
    tour.next();
    tour.next();
    expect(tour.get()).toMatchObject({ step: 2, message: false });
    clock.advance(untilChanged);
    expect(tour.get()).toMatchObject({ step: 2, message: true, pointer: undefined });
    expect(devScript(edits)).toBe(muxaScript);
    // Nothing started, so nothing was stopped
    expect(stream()).toEqual([]);
    expect(runner.running().api).toBe(false);
  });
});

describe("the virtual visitor's pointer", () => {
  const shopping = () => {
    const page = pageAt(0);
    page.tour.next();
    page.clock.advance(untilShopping);
    return page;
  };

  it("moves to its target for half a second, presses it, and moves on", () => {
    const { tour, clock, presses } = shopping();
    const product = { type: "product", productId: "mug" };
    expect(tour.get().pointer).toEqual({ target: product, pressed: false });
    clock.advance(untilPress - 1);
    expect(presses).toEqual([]);
    clock.advance(1);
    expect(tour.get().pointer).toEqual({ target: product, pressed: true });
    expect(presses).toEqual([product]);
    clock.advance(restTime);
    expect(tour.get().pointer).toEqual({ target: { type: "back" }, pressed: false });
  });

  it("waits 5 s after a press or a key of the real visitor, and the tour goes on", () => {
    const { tour, clock, presses } = shopping();
    clock.advance(untilPress + 100);
    tour.visitorInput();
    clock.advance(visitorPause - 1);
    expect(presses).toHaveLength(1);
    expect(tour.get().step).toBe(1);
    clock.advance(1 + untilPress);
    expect(presses.map(({ type }) => type)).toEqual(["product", "back"]);
    clock.advance(untilFailure);
    expect(tour.get()).toMatchObject({ step: 1, message: true });
  });

  it("leaves a page the real visitor opened by its link back to the list", () => {
    const { clock, preview, presses } = shopping();
    clock.advance(act + untilPress);
    // The list again, where the next press would be the one on +
    preview.open("/cart");
    clock.advance(act);
    expect(presses.map(({ type }) => type)).toEqual(["product", "back", "back"]);
  });
});

describe("the times of the keys", () => {
  it("delete as a held Backspace does: one character, the repeat delay, and then one every 14 ms", () => {
    expect([0, 1, 2, 3, 50].map((index) => keyTime("erase", index))).toEqual([
      0,
      eraseRepeatDelay,
      eraseRepeatTime,
      eraseRepeatTime,
      eraseRepeatTime,
    ]);
    expect([eraseRepeatDelay, eraseRepeatTime]).toEqual([350, 14]);
  });

  it("type with uneven times: the base times a factor by the character's place, and longer after a space", () => {
    expect([typeKeyBase, afterSpaceTime]).toEqual([55, 140]);
    expect(typeKeyFactors).toEqual([1.0, 0.7, 1.4, 0.8, 1.9, 0.6, 1.1, 0.9, 1.6, 0.75, 1.25, 0.85]);
    // "muxa -s api": the `-` and the `a` of `api` follow a space
    expect(Array.from("muxa -s api", (_, index) => keyTime("type", index, "muxa -s api"))).toEqual([
      55,
      39,
      77,
      44,
      105,
      33 + 140,
      61,
      50,
      88 + 140,
      41,
      69,
    ]);
    // The cycle starts again at the thirteenth character
    expect(keyTime("type", 12, "x".repeat(13))).toBe(55);
    expect(keyTime("type", 13, "x".repeat(14))).toBe(39);
  });
});

describe("the step of the changed line", () => {
  it("stops concurrently and the virtual visitor at the press, with no message", () => {
    const { tour, runner, edits, stream } = pageAt(1);
    tour.next();
    expect(tour.get()).toEqual({ ...noTour, step: 2 });
    expect(stream().at(-1)).toBe("^C");
    expect(runner.get().stream?.prompt).toBe(true);
    expect(runner.running()).toEqual({ api: false, web: false, database: false });
    expect(shownDevScript(edits)).toBe(concurrentlyCommand);
  });

  it("puts the caret at the end of the dev script, and deletes it as a held Backspace does", () => {
    const { tour, clock, edits, carets } = pageAt(1);
    const endOfScript = (edits.text("package.json") ?? "").indexOf(oldKeys) + oldKeys.length;
    tour.next();
    clock.advance(beats.afterInterrupt - 1);
    expect(carets).toEqual([]);
    clock.advance(1);
    expect(carets).toEqual([endOfScript]);
    expect(shownDevScript(edits)).toBe(concurrentlyCommand);

    clock.advance(beats.afterCaret - 1);
    expect(shownDevScript(edits)).toBe(concurrentlyCommand);
    clock.advance(1);
    expect(shownDevScript(edits)).toBe(concurrentlyCommand.slice(0, -1));
    expect(carets.at(-1)).toBe(endOfScript - 1);
    expect(edits.isUnsaved("package.json")).toBe(true);

    // The key's repeat delay, and then a character every 14 ms
    clock.advance(eraseRepeatDelay - 1);
    expect(shownDevScript(edits)).toBe(concurrentlyCommand.slice(0, -1));
    clock.advance(1);
    expect(shownDevScript(edits)).toBe(concurrentlyCommand.slice(0, -2));
    clock.advance(eraseRepeatTime - 1);
    expect(shownDevScript(edits)).toBe(concurrentlyCommand.slice(0, -2));
    clock.advance(1 + 9 * eraseRepeatTime);
    expect(shownDevScript(edits)).toBe(concurrentlyCommand.slice(0, -12));

    clock.advance(eraseTime - eraseRepeatDelay - 10 * eraseRepeatTime);
    expect(shownDevScript(edits)).toBe("");
    expect(devScript(edits)).toBe(concurrentlyCommand);
  });

  it("types the muxa command with the time of each key before it", () => {
    const { tour, clock, edits } = pageAt(1);
    tour.next();
    clock.advance(untilTyping);
    expect(shownDevScript(edits)).toBe("");
    for (let index = 0; index < newKeys.length; index++) {
      clock.advance(keyTime("type", index, newKeys) - 1);
      expect(shownDevScript(edits)).toBe(muxaScript.slice(0, index));
      clock.advance(1);
      expect(shownDevScript(edits)).toBe(muxaScript.slice(0, index + 1));
    }
    expect(edits.isUnsaved("package.json")).toBe(true);
    expect(tour.get().message).toBe(false);
  });

  it("saves the file half a second after the last key, and then shows its message and waits", () => {
    const { tour, clock, runner, edits, stream, presses } = pageAt(1);
    const pressed = presses.length;
    tour.next();
    clock.advance(untilSave - 1);
    expect(shownDevScript(edits)).toBe(muxaScript);
    expect(devScript(edits)).toBe(concurrentlyCommand);
    clock.advance(1);
    expect(devScript(edits)).toBe(muxaScript);
    expect(edits.isUnsaved("package.json")).toBe(false);
    expect(edits.isModified("package.json")).toBe(false);

    clock.advance(beats.afterSave - 1);
    expect(tour.get().message).toBe(false);
    clock.advance(1);
    expect(tour.get()).toEqual({ ...noTour, step: 2, message: true });

    // Nothing runs, and the terminal waits at its prompt
    clock.advance(60_000);
    expect(tour.get()).toEqual({ ...noTour, step: 2, message: true });
    expect(runner.get().runner).toBe("concurrently");
    expect(runner.get().stream?.prompt).toBe(true);
    expect(stream().at(-1)).toBe("^C");
    expect(runner.running()).toEqual({ api: false, web: false, database: false });
    expect(presses).toHaveLength(pressed);
  });

  it("takes no press on a button while its acts run", () => {
    const { tour, clock } = pageAt(1);
    tour.next();
    clock.advance(untilTyping);
    tour.next();
    expect(tour.get()).toMatchObject({ step: 2, message: false });
  });
});

describe("the step of muxa", () => {
  it("enters bun run dev, and then starts the muxa screen with its message, and then the virtual visitor", () => {
    const { tour, clock, runner, stream, selected, preview, screen, presses } = pageAt(2);
    const pressed = presses.length;
    tour.next();
    expect(tour.get()).toEqual({ ...noTour, step: 3 });
    expect(stream().slice(-2)).toEqual(["^C", "$ bun run dev"]);
    expect(runner.get().stream?.prompt).toBe(false);

    clock.advance(beats.afterEnter - 1);
    expect(runner.get().runner).toBe("concurrently");
    clock.advance(1);
    expect(runner.get()).toEqual({ runner: "muxa" });
    expect(selected()).toBe("api:dev");
    expect(processCounts(screen.get())).toEqual({ running: 3, stopped: 0 });
    // The cart is empty again, on the shop's first page
    expect(preview.isFirst()).toBe(true);
    expect(tour.get()).toEqual({ ...noTour, step: 3, message: true });

    clock.advance(beats.beforeVisitor - 1);
    expect(tour.get().pointer).toBeUndefined();
    clock.advance(1);
    expect(tour.get().pointer).toBeDefined();
    expect(presses).toHaveLength(pressed);
  });

  it("fails the fourth + under muxa too, and each tab holds its own program's lines", () => {
    const { tour, clock, output } = pageAt(2);
    tour.next();
    clock.advance(beats.afterEnter + beats.beforeVisitor);
    const firstApiLineCount = output("api:dev").length;
    clock.advance(untilFailure - 1);
    expect(tour.get().failed).toBe(false);
    clock.advance(1);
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
    expect(tour.get()).toMatchObject({ step: 3, message: true, failed: true });
  });

  it("keeps the failed request at the end of api's tab, however long the step waits", () => {
    const { tour, clock, output, presses } = pageAt(3);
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
});

describe("the steps of the tabs", () => {
  it("select web:dev and then db at a press, each with its message at once", () => {
    const { tour, selected } = pageAt(3);
    expect(selected()).toBe("api:dev");
    tour.next();
    expect(tour.get()).toMatchObject({ step: 4, message: true, failed: false });
    expect(selected()).toBe("web:dev");
    tour.next();
    expect(tour.get()).toMatchObject({ step: 5, message: true });
    expect(selected()).toBe("db");
  });

  it("keep the virtual visitor loading pages, so web prints on", () => {
    const { tour, clock, output, presses } = pageAt(4);
    const before = output("web:dev").length;
    const pressed = presses.length;
    clock.advance(2 * lookAroundEvery);
    expect(output("web:dev").length).toBe(before + 2);
    expect(presses.slice(pressed).map(({ type }) => type)).not.toContain("add");
    expect(tour.get().pointer).toBeDefined();
  });

  it("have a virtual visitor that only loads pages after a press that came before the failure", () => {
    for (const wait of [0, beats.beforeVisitor + round]) {
      const { tour, clock, presses, output } = pageAt(2);
      tour.next();
      clock.advance(beats.afterEnter + wait);
      const added = adds(output("api:dev")).length;
      tour.next();
      expect(tour.get()).toMatchObject({ step: 4, message: true });
      clock.advance(60_000);
      expect(presses.length).toBeGreaterThan(10);
      expect(adds(output("api:dev"))).toHaveLength(added);
      expect(tour.get().failed).toBe(false);
    }
  });
});

describe("the last step of the tour", () => {
  const last = tourSteps.length - 1;

  it("stops the virtual visitor, and its pointer goes", () => {
    const { tour, clock, presses } = pageAt(last);
    expect(tour.get()).toEqual({ ...noTour, step: 6, message: true });
    const before = presses.length;
    clock.advance(60_000);
    expect(presses).toHaveLength(before);
    // The last step has no next one
    tour.next();
    expect(tour.get().step).toBe(last);
  });

  it("ticks a save of a shop's file that compiles", () => {
    const { tour, compiled } = pageAt(last);
    compiled("web/src/components/Header.tsx", false);
    expect(tour.get().ticks["save-shop-file"]).toBe(false);
    compiled("web/src/components/Header.tsx", true);
    expect(tour.get().ticks["save-shop-file"]).toBe(true);
  });

  it("ticks a request sent while the database is stopped, and then the database that runs again", async () => {
    const { tour, screen, preview } = pageAt(last);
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
    const { tour, screen } = pageAt(last);
    screen.dispatch({ type: "enter-copy-mode" });
    screen.dispatch({ type: "copy-selection" });
    expect(tour.get().ticks["copy-output"]).toBe(false);
    screen.dispatch({ type: "enter-copy-mode" });
    screen.dispatch({ type: "start-selection" });
    screen.dispatch({ type: "copy-selection" });
    expect(tour.get().ticks["copy-output"]).toBe(true);
  });

  it("ticks nothing in an earlier step", () => {
    const { tour, compiled } = pageAt(last - 1);
    compiled("web/src/components/Header.tsx", true);
    expect(tour.get().ticks).toEqual(noTicks);
  });
});

describe("the end of the tour", () => {
  /** muxa runs the project, with its command saved and in the editor, and nothing of the tour moves on. */
  const expectMuxa = ({ tour, clock, runner, edits, preview, presses, screen }: Page) => {
    expect(tour.get()).toEqual(noTour);
    expect(runner.get()).toEqual({ runner: "muxa" });
    expect(runner.running()).toEqual({ api: true, web: true, database: true });
    expect(devScript(edits)).toBe(muxaScript);
    expect(shownDevScript(edits)).toBe(muxaScript);
    expect(edits.isUnsaved("package.json")).toBe(false);
    expect(edits.isModified("package.json")).toBe(false);
    expect(preview.get().served).toBe(true);
    const before = {
      pressed: presses.length,
      screen: screen.get(),
      text: edits.text("package.json"),
    };
    clock.advance(60_000);
    expect(tour.get()).toEqual(noTour);
    expect(presses).toHaveLength(before.pressed);
    expect(screen.get()).toBe(before.screen);
    expect(edits.text("package.json")).toBe(before.text);
    expect(runner.get()).toEqual({ runner: "muxa" });
  };
  type Page = ReturnType<typeof tourPage>;

  it("leaves the project under muxa when it ends in the first step, with the shop in the preview", () => {
    const page = pageAt(0);
    page.tour.end();
    expectMuxa(page);
    expect(page.commandLine.get().text).toBe(firstCommandLine);
    expect(isFirstSampleProject(page.stores)).toBe(false);
  });

  it("leaves the project under muxa when it ends in the step of concurrently, at each beat of its start", () => {
    const waits = [
      0,
      beats.beforeConcurrently,
      beats.beforeConcurrently + beats.beforeShop,
      untilShopping + act,
      untilShopping + untilFailure,
    ];
    for (const wait of waits) {
      const page = pageAt(0);
      page.tour.next();
      page.clock.advance(wait);
      page.tour.end();
      expectMuxa(page);
    }
  });

  it("leaves the project under muxa when it ends in the middle of the typing", () => {
    const waits = [
      0,
      beats.afterInterrupt,
      untilErase,
      untilErase + eraseRepeatDelay + 20 * eraseRepeatTime,
      untilTyping - 1,
      untilTyping + keyTime("type", 0, newKeys),
      untilTyping + Math.round(typeTime / 2),
      untilSave - 1,
      untilSave,
    ];
    for (const wait of waits) {
      const page = pageAt(1);
      page.tour.next();
      page.clock.advance(wait);
      expect(page.tour.get()).toMatchObject({ step: 2, message: false });
      page.tour.end();
      expectMuxa(page);
    }
  });

  it("leaves the project under muxa when it ends in the step of the changed line, and before the muxa screen", () => {
    const changed = pageAt(2);
    changed.tour.end();
    expectMuxa(changed);

    const entered = pageAt(2);
    entered.tour.next();
    entered.clock.advance(beats.afterEnter - 1);
    entered.tour.end();
    expectMuxa(entered);
  });

  it("keeps muxa as it is when it ends in a later step", () => {
    for (const step of [3, 4, 5, 6]) {
      const page = pageAt(step);
      const before = page.screen.get();
      const selected = page.selected();
      page.tour.end();
      expect(page.screen.get()).toBe(before);
      expect(page.selected()).toBe(selected);
      expectMuxa(page);
    }
  });

  it("starts again from the first step at another press on Show me, from any step and from the typing", () => {
    const restarted = (page: Page) => {
      page.tour.start();
      expect(page.tour.get()).toEqual({ ...noTour, step: 0, message: true });
      expect(page.runner.get()).toEqual({
        runner: "concurrently",
        stream: { lines: [], prompt: true },
      });
      expect(devScript(page.edits)).toBe(concurrentlyCommand);
      expect(shownDevScript(page.edits)).toBe(concurrentlyCommand);
      expect(page.preview.get().served).toBe(false);
      const pressed = page.presses.length;
      page.clock.advance(60_000);
      expect(page.tour.get()).toEqual({ ...noTour, step: 0, message: true });
      expect(page.stream()).toEqual([]);
      expect(page.presses).toHaveLength(pressed);
    };
    for (let step = 0; step < tourSteps.length; step++) restarted(pageAt(step));
    const typing = pageAt(1);
    typing.tour.next();
    typing.clock.advance(untilTyping + Math.round(typeTime / 2));
    restarted(typing);
  });
});

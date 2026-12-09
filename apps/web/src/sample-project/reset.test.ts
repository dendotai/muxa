import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCommandLine, firstCommandLine } from "../command-line";
import {
  createSimulatedScreen,
  initialScreen,
  isFirstScreen,
  processCounts,
  rowText,
  running,
} from "../simulated-screen";
import { autoSaveDelay, linkAutoSave } from "./auto-save";
import { linkDevScript } from "./dev-script-link";
import { serverPath } from "./edit-lines";
import { createSampleProjectEdits } from "./edits";
import { createPreview } from "./preview";
import { isFirstSampleProject, resetSampleProject } from "./reset";
import { linkServerEdits } from "./server-edits-link";

/** The stores of a page, linked as the page links them. */
function page() {
  const edits = createSampleProjectEdits();
  const commandLine = createCommandLine();
  const screen = createSimulatedScreen();
  const preview = createPreview({
    running: () => running(screen.get()),
    print: (lines) => screen.dispatch({ type: "print", lines }),
    firstPagePrinted: true,
  });
  // The component of the screen does this in the page
  commandLine.subscribe(() =>
    screen.dispatch({ type: "run", processes: commandLine.get().started.processes }),
  );
  linkDevScript(commandLine, edits);
  linkServerEdits(edits, screen);
  linkAutoSave(edits);
  const stores = { edits, commandLine, preview, screen };
  const output = () =>
    screen.get().processes.map((process) => process.output.map(rowText).join("\n"));
  return { ...stores, stores, output };
}

const add = (preview: ReturnType<typeof createPreview>, id: string) =>
  preview.fetch("/api/cart", { method: "POST", body: JSON.stringify({ id }) });

describe("each store's reset", () => {
  it("gives the command line its first command and the processes it starts", () => {
    const commandLine = createCommandLine();
    const first = commandLine.get();
    commandLine.set("muxa -s api dev");
    commandLine.set("muxa -s");
    expect(commandLine.isFirst()).toBe(false);
    commandLine.reset();
    expect(commandLine.get()).toBe(first);
    expect(commandLine.get().text).toBe(firstCommandLine);
    expect(commandLine.isFirst()).toBe(true);
  });

  it("gives the screen a new start, at the size it has and with the focus where it is", () => {
    const screen = createSimulatedScreen();
    screen.dispatch({ type: "resize", columns: 90, rows: 20 });
    screen.dispatch({ type: "focus" });
    expect(isFirstScreen(screen.get())).toBe(true);
    screen.dispatch({ type: "select-next" });
    screen.dispatch({ type: "stop" });
    expect(isFirstScreen(screen.get())).toBe(false);
    expect(processCounts(screen.get())).toEqual({ running: 2, stopped: 1 });
    screen.reset();
    expect(screen.get()).toEqual({
      ...initialScreen,
      size: { columns: 90, rows: 20 },
      focused: true,
    });
    expect(isFirstScreen(screen.get())).toBe(true);
  });

  it("calls no listener of the screen when it is a new start already", () => {
    const screen = createSimulatedScreen();
    const listener = vi.fn();
    screen.subscribe(listener);
    screen.reset();
    expect(listener).not.toHaveBeenCalled();
  });

  it("gives the preview its first page and its first database, and prints nothing for that page", async () => {
    const printed: string[] = [];
    const preview = createPreview({
      running: () => ({ api: true, web: true, database: true }),
      print: (lines) => printed.push(...lines.map(({ row }) => rowText(row))),
      firstPagePrinted: true,
    });
    preview.firstPageLoaded();
    await add(preview, "mug");
    preview.open("/cart");
    expect(preview.isFirst()).toBe(false);
    printed.length = 0;
    preview.reset();
    expect(preview.get()).toMatchObject({ history: ["/"], served: true, resets: 1 });
    expect(preview.isFirst()).toBe(true);
    // The requests of the first page, which its script sends as it starts
    const [, cart] = await Promise.all([
      preview.fetch("/api/products"),
      preview.fetch("/api/cart"),
    ]);
    expect(await cart.json()).toEqual([]);
    expect(printed).toEqual([]);
    await preview.fetch("/api/cart");
    expect(printed).toEqual(["GET /api/cart 200"]);
  });

  it("tells a listener of the saves that a reset changed the file", () => {
    const edits = createSampleProjectEdits();
    const changes: [string, boolean][] = [];
    edits.subscribeSaves((path, reset) => {
      changes.push([path, reset]);
    });
    edits.writeFile("compose.yaml", "services: {}");
    edits.reset();
    expect(changes).toEqual([
      ["compose.yaml", false],
      ["compose.yaml", true],
    ]);
  });
});

describe("the reset of the sample project", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives every store its first state after a change in each", async () => {
    const { stores, edits, commandLine, preview, screen, output } = page();
    const firstOutput = output();
    expect(isFirstSampleProject(stores)).toBe(true);

    edits.writeFile("web/src/App.tsx", "export const App = () => null;");
    edits.writeFile(serverPath, "// nothing");
    // Typed and not saved yet
    edits.setText("compose.yaml", "services: {}");
    commandLine.set("muxa -s web dev -s api dev");
    preview.firstPageLoaded();
    await add(preview, "mug");
    preview.open("/cart");
    screen.dispatch({ type: "stop" });
    expect(output()).not.toEqual(firstOutput);
    expect(edits.isUnsaved("compose.yaml")).toBe(true);
    expect(isFirstSampleProject(stores)).toBe(false);

    resetSampleProject(stores);
    expect(isFirstSampleProject(stores)).toBe(true);
    expect(edits.isModified("web/src/App.tsx")).toBe(false);
    expect(edits.isModified("package.json")).toBe(false);
    expect(edits.isUnsaved("compose.yaml")).toBe(false);
    expect(commandLine.get().text).toBe(firstCommandLine);
    expect(preview.get().history).toEqual(["/"]);
    expect(screen.get().processes).toBe(initialScreen.processes);

    // Nothing follows the reset: no save of a file, no restart of the api, no line of the first page
    await Promise.all([preview.fetch("/api/products"), preview.fetch("/api/cart")]);
    vi.advanceTimersByTime(autoSaveDelay);
    expect(output()).toEqual(firstOutput);
    expect(isFirstSampleProject(stores)).toBe(true);
  });

  it("is a change in one store alone that makes the project differ from its first state", () => {
    const changes: ((stores: ReturnType<typeof page>) => void)[] = [
      ({ edits }) => edits.setText("compose.yaml", "services: {}"),
      ({ commandLine }) => commandLine.set("muxa -s api dev"),
      ({ preview }) => preview.open("/cart"),
      ({ screen }) => screen.dispatch({ type: "stop" }),
    ];
    for (const change of changes) {
      const changed = page();
      change(changed);
      expect(isFirstSampleProject(changed.stores)).toBe(false);
      resetSampleProject(changed.stores);
      expect(isFirstSampleProject(changed.stores)).toBe(true);
    }
  });
});

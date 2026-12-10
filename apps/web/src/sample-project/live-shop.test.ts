import { describe, expect, it, vi } from "vitest";
import { createSimulatedScreen, programsOf, rowText, running } from "../simulated-screen";
import { buildTimeApp } from "./build-time-app.gen";
import { createSampleProjectEdits } from "./edits";
import { createLiveApp } from "./live-app";
import { createLiveShop } from "./live-shop";
import { createPreview } from "./preview";
import { loadApp } from "./run-app";

const headerPath = "web/src/components/Header.tsx";

/** A page with the shop as the build made it, following the saves of its files. */
function page() {
  const edits = createSampleProjectEdits();
  const screen = createSimulatedScreen();
  const preview = createPreview({
    running: () => running(screen.get()),
    print: (lines) => screen.dispatch({ type: "print", lines }),
    firstPagePrinted: true,
  });
  const liveShop = createLiveShop({ edits, preview, programs: programsOf(screen) });
  const first = loadApp(buildTimeApp.script, liveShop.runtime);
  if ("error" in first) throw new Error(first.error.message);
  const liveApp = createLiveApp({
    preview,
    first,
    webRuns: liveShop.webRuns,
    onError: liveShop.onRuntimeError,
  });
  liveShop.followSaves(liveApp);
  const type = (path: string, from: string, to: string) =>
    edits.setText(path, (edits.text(path) ?? "").replace(from, to));
  /** The lines the web server printed since the page's first frame */
  const webLines = () => (screen.get().processes[1]?.output ?? []).map(rowText).slice(8);
  return { edits, screen, liveShop, liveApp, first, type, webLines };
}

describe("the shop of the saved files", () => {
  it("is drawn again at a save, with the hot reload of the saved file, and not as the visitor types", async () => {
    const { edits, liveApp, first, type, webLines } = page();
    type(headerPath, "<strong>Shop", "<strong>Store");
    await new Promise((resolve) => setTimeout(resolve));
    expect(webLines()).toEqual([]);
    expect(liveApp.get().app).toBe(first);

    edits.save(headerPath);
    await vi.waitFor(() =>
      expect(webLines()).toEqual(["[vite] (client) hmr update /src/components/Header.tsx"]),
    );
    expect(liveApp.get().app).not.toBe(first);
  });

  it("has the error of a saved text that does not compile, and the web server prints it", async () => {
    const { edits, liveShop, type, webLines } = page();
    type(headerPath, "</header>", "</header");
    expect(liveShop.shopError.get()).toBeUndefined();
    edits.save(headerPath);
    await vi.waitFor(() => expect(liveShop.shopError.get()).toBeDefined());
    expect(liveShop.shownError.get()).toMatchObject({
      kind: "compile",
      error: { file: headerPath },
      source: edits.savedText(headerPath),
    });
    expect(webLines()).toHaveLength(1);
    expect(webLines()[0]).toContain("[vite] Internal server error: src/components/Header.tsx:");

    type(headerPath, "</header", "</header>");
    edits.save(headerPath);
    await vi.waitFor(() => expect(liveShop.shopError.get()).toBeUndefined());
    expect(webLines().at(-1)).toBe("[vite] (client) hmr update /src/components/Header.tsx");
    expect(webLines()).toHaveLength(2);
  });

  it("prints nothing for a save while the web server is stopped", async () => {
    const { edits, screen, type, webLines } = page();
    screen.dispatch({ type: "select-next" });
    screen.dispatch({ type: "stop" });
    type(headerPath, "<strong>Shop", "<strong>Store");
    edits.save(headerPath);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(webLines()).toEqual([]);
  });
});

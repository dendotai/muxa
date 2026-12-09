import { describe, expect, it } from "vitest";
import { createLiveApp } from "./live-app";
import { createPreview } from "./preview";
import type { AppError, LoadedApp } from "./run-app";

const script = (hooks = "useState useEffect"): LoadedApp => ({ App: () => null, hooks });

function page({ webRuns = true } = {}) {
  const errors: AppError[] = [];
  const preview = createPreview({
    running: () => ({ api: true, web: webRuns, database: true }),
    print: () => {},
  });
  const first = script();
  const liveApp = createLiveApp({
    preview,
    first,
    webRuns: () => webRuns,
    onError: (error) => errors.push(error),
  });
  return { preview, first, liveApp, errors };
}

describe("the script that draws the preview's page", () => {
  it("is the new script at once, with no page load", () => {
    const { liveApp } = page();
    const edited = script();
    liveApp.compiled(edited);
    expect(liveApp.get()).toEqual({ load: 0, served: true, app: edited });
  });

  it("gets a page load when it calls other hooks than the script on the page", () => {
    const { liveApp } = page();
    const edited = script("useState useState useEffect");
    liveApp.compiled(edited);
    expect(liveApp.get()).toEqual({ load: 1, served: true, app: edited });
  });

  it("is the new script only from the next page load on while the web server is stopped", () => {
    const { liveApp, preview, first } = page({ webRuns: false });
    const edited = script();
    liveApp.compiled(edited);
    expect(liveApp.get().app).toBe(first);
    preview.reload();
    expect(liveApp.get()).toEqual({ load: 1, served: false, app: edited });
  });

  it("gives way to the last script that drew a page when it throws in its place, with no page load", () => {
    const { liveApp, first, preview, errors } = page();
    const edited = script();
    liveApp.compiled(edited);
    liveApp.thrown(edited, { message: "nope is not defined" });
    expect(liveApp.get()).toEqual({ load: 0, served: true, app: first });
    expect(errors).toEqual([{ message: "nope is not defined" }]);
    preview.reload();
    expect(liveApp.get().app).toBe(first);
  });

  it("gets a page load of its own when its page is gone in the place of another script", () => {
    const { liveApp, errors } = page();
    const edited = script();
    liveApp.compiled(edited);
    liveApp.crashed(edited, { message: "Rendered fewer hooks than expected." });
    expect(liveApp.get()).toEqual({ load: 1, served: true, app: edited });
    expect(errors).toHaveLength(1);
  });

  it("gives way to the last script that drew a page when it loses its own page too", () => {
    const { liveApp, first } = page();
    const edited = script();
    liveApp.compiled(edited);
    liveApp.crashed(edited, { message: "products is not defined" });
    liveApp.crashed(edited, { message: "products is not defined" });
    expect(liveApp.get()).toEqual({ load: 2, served: true, app: first });
  });

  it("stays once it drew a page, and a later script that loses its page gives way to it", () => {
    const { liveApp } = page();
    const [second, third] = [script(), script()];
    liveApp.compiled(second);
    liveApp.drawn(second);
    liveApp.compiled(third);
    liveApp.crashed(third, { message: "cart is not defined" });
    liveApp.crashed(third, { message: "cart is not defined" });
    expect(liveApp.get().app).toBe(second);
  });

  it("leaves the page empty when the last script that drew a page loses another", () => {
    const { liveApp, first, preview } = page();
    preview.open("/cart");
    liveApp.crashed(first, { message: "cart is not defined" });
    expect(liveApp.get()).toEqual({ load: 1, served: true, app: undefined });
    const edited = script();
    liveApp.compiled(edited);
    expect(liveApp.get()).toEqual({ load: 2, served: true, app: edited });
  });
});

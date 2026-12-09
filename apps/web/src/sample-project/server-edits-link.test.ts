import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, initialScreen, type ScreenAction } from "../simulated-screen";
import { rowText } from "../simulated-screen/styled-text";
import { editPause } from "./after-pause";
import { serverPath } from "./edit-lines";
import { createSampleProjectEdits } from "./edits";
import { linkServerEdits } from "./server-edits-link";

function page() {
  let state = initialScreen;
  const screen = {
    get: () => state,
    dispatch(action: ScreenAction) {
      state = act(state, action);
    },
  };
  const edits = createSampleProjectEdits();
  const unlink = linkServerEdits(edits, screen);
  const type = (text: string) => edits.setText(serverPath, (edits.text(serverPath) ?? "") + text);
  const restarts = () =>
    (state.processes[0]?.output ?? []).filter((row) => rowText(row).includes("Restarting")).length;
  return { edits, screen, type, restarts, unlink };
}

describe("the link of api/src/server.ts and the api", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts the api again once for a burst of typing, after the visitor pauses", () => {
    const { type, restarts } = page();
    for (const key of "// twenty characters") {
      type(key);
      vi.advanceTimersByTime(editPause / 4);
    }
    expect(restarts()).toBe(0);
    vi.advanceTimersByTime(editPause);
    expect(restarts()).toBe(1);
  });

  it("leaves the api as it is for a text that is the one it started with", () => {
    const { edits, type, restarts } = page();
    type("x");
    edits.reset();
    vi.advanceTimersByTime(editPause);
    expect(restarts()).toBe(0);
  });

  it("prints nothing for an edit of another file", () => {
    const { edits, screen } = page();
    edits.setText("compose.yaml", "services: {}");
    vi.advanceTimersByTime(editPause);
    expect(screen.get()).toBe(initialScreen);
  });

  it("ends with the returned function", () => {
    const { type, restarts, unlink } = page();
    type("x");
    unlink();
    vi.advanceTimersByTime(editPause);
    expect(restarts()).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { act, initialScreen, programsOf, type ScreenAction } from "../simulated-screen";
import { rowText } from "../simulated-screen/styled-text";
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
  const unlink = linkServerEdits(edits, programsOf(screen));
  const type = (text: string) => edits.setText(serverPath, (edits.text(serverPath) ?? "") + text);
  const restarts = () =>
    (state.processes[0]?.output ?? []).filter((row) => rowText(row).includes("Restarting")).length;
  return { edits, screen, type, restarts, unlink };
}

describe("the link of api/src/server.ts and the api", () => {
  it("starts the api again at a save of the file, and not as the visitor types", () => {
    const { edits, type, restarts } = page();
    for (const key of "// twenty characters") type(key);
    expect(restarts()).toBe(0);
    edits.save(serverPath);
    expect(restarts()).toBe(1);
  });

  it("leaves the api as it is at a save of the text it started with", () => {
    const { edits, restarts } = page();
    edits.save(serverPath);
    expect(restarts()).toBe(0);
  });

  it("leaves the api as it is at a reset of the file", () => {
    const { edits, type, restarts } = page();
    type("x");
    edits.save(serverPath);
    edits.reset();
    expect(restarts()).toBe(1);
  });

  it("prints nothing for a save of another file", () => {
    const { edits, screen } = page();
    edits.writeFile("compose.yaml", "services: {}");
    expect(screen.get()).toBe(initialScreen);
  });

  it("ends with the returned function", () => {
    const { edits, type, restarts, unlink } = page();
    type("x");
    unlink();
    edits.save(serverPath);
    expect(restarts()).toBe(0);
  });
});

import { running, simulatedScreen } from "../simulated-screen";
import { afterPause, editPause } from "./after-pause";
import { editLines, serverPath } from "./edit-lines";
import { type SampleProjectEdits, sampleProjectEdits } from "./edits";

type Screen = Pick<typeof simulatedScreen, "get" | "dispatch">;

/**
 * Links the text of `api/src/server.ts` and the process that runs the api: once a visitor pauses
 * after an edit, the api starts again and prints so. Returns the function that ends the link.
 */
export function linkServerEdits(
  edits: SampleProjectEdits = sampleProjectEdits,
  screen: Screen = simulatedScreen,
  pause = editPause,
): () => void {
  let startedWith = edits.text(serverPath);
  const restart = afterPause(pause, () => {
    const text = edits.text(serverPath);
    if (text === startedWith) return;
    startedWith = text;
    screen.dispatch({ type: "print", lines: editLines(serverPath, running(screen.get())) });
  });
  const unsubscribe = edits.subscribe((path) => {
    if (path === serverPath) restart();
  });
  return () => {
    unsubscribe();
    restart.cancel();
  };
}

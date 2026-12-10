import { projectRunner } from "../runners";
import type { Programs } from "../simulated-screen";
import { editLines, serverPath } from "./edit-lines";
import { type SampleProjectEdits, sampleProjectEdits } from "./edits";

/**
 * Links `api/src/server.ts` and the process that runs the api: at each save of the file with a new
 * text, the api starts again and prints so. A reset of the file is no save: the api is the one
 * that started with that text. Returns the function that ends the link.
 */
export function linkServerEdits(
  edits: Pick<SampleProjectEdits, "subscribeSaves"> = sampleProjectEdits,
  programs: Programs = projectRunner,
): () => void {
  return edits.subscribeSaves((path, reset) => {
    if (path !== serverPath || reset) return;
    programs.print(editLines(serverPath, programs.running()));
  });
}

import { afterPause } from "./after-pause";
import { type SampleProjectEdits, sampleProjectEdits } from "./edits";

/** How long after the last key a file with unsaved text is saved. */
export const autoSaveDelay = 1000;

/**
 * Saves each file once the visitor pauses after an edit of it, as the auto-save of a desktop
 * editor does after a delay. Returns the function that ends it.
 */
export function linkAutoSave(
  edits: SampleProjectEdits = sampleProjectEdits,
  delay = autoSaveDelay,
): () => void {
  const saves = new Map<string, ReturnType<typeof afterPause>>();
  const unsubscribe = edits.subscribe((path) => {
    const save = saves.get(path) ?? afterPause(delay, () => edits.save(path));
    saves.set(path, save);
    // A text that is the saved one again, after a save or a reset, waits for no save
    if (edits.isUnsaved(path)) save();
    else save.cancel();
  });
  return () => {
    unsubscribe();
    for (const save of saves.values()) save.cancel();
  };
}

import { type SampleProjectEdits, sampleProjectEdits } from "./edits";

/**
 * The file the editor shows, by its path, or `undefined` while it shows none. A file that the
 * editor leaves, for another file or for none, is saved.
 */
export function createOpenFile(
  firstPath: string | undefined,
  edits: Pick<SampleProjectEdits, "save"> = sampleProjectEdits,
) {
  let path = firstPath;
  const listeners = new Set<() => void>();
  return {
    get: () => path,
    open(next: string | undefined) {
      if (next === path) return;
      if (path !== undefined) edits.save(path);
      path = next;
      for (const listener of listeners) listener();
    },
    /** Calls `listener` after each change, until the returned function is called */
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

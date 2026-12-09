import { useSyncExternalStore } from "react";
import { type SampleFile, sampleFiles } from "./files";

/** The texts of the sample project's files as the visitor has edited them. */
export type SampleProjectEdits = {
  /** The current text of a file, or `undefined` for a path that is no file of the project. */
  text(path: string): string | undefined;
  /** Sets the text of a file of the project. Another path changes nothing. */
  setText(path: string, text: string): void;
  /** Whether the current text of a file differs from the text it started with. */
  isModified(path: string): boolean;
  /** Gives every file the text it started with. */
  reset(): void;
  /**
   * Calls the listener with the path of each file whose text changes, and whether a reset changed
   * it, until the returned function runs.
   */
  subscribe(listener: (path: string, reset: boolean) => void): () => void;
};

export function createSampleProjectEdits(
  files: readonly SampleFile[] = sampleFiles,
): SampleProjectEdits & { texts(): ReadonlyMap<string, string> } {
  const originalTexts = new Map(files.map(({ path, text }) => [path, text]));
  // Replaced at each change, so a reader can tell a change by comparing two of them.
  let texts: ReadonlyMap<string, string> = originalTexts;
  const listeners = new Set<(path: string, reset: boolean) => void>();

  const setText = (path: string, text: string, reset = false) => {
    if (!texts.has(path) || texts.get(path) === text) return;
    texts = new Map(texts).set(path, text);
    for (const listener of listeners) listener(path, reset);
  };

  return {
    texts: () => texts,
    text: (path) => texts.get(path),
    setText: (path, text) => setText(path, text),
    isModified: (path) => texts.get(path) !== originalTexts.get(path),
    reset: () => {
      for (const [path, text] of originalTexts) setText(path, text, true);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const edits = createSampleProjectEdits();

/** The edits of the page's one sample project. */
export const sampleProjectEdits: SampleProjectEdits = edits;

/** The edits of the page's sample project, for a component that draws again at each change. */
export function useSampleProjectEdits(): SampleProjectEdits {
  useSyncExternalStore(edits.subscribe, edits.texts, edits.texts);
  return edits;
}

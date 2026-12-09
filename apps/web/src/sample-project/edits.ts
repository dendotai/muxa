import { useSyncExternalStore } from "react";
import { type SampleFile, sampleFiles } from "./files";

/**
 * The texts of the sample project's files: the text of each in the editor, as the visitor typed it,
 * and its saved text, which is the file on the project's disk. Every program reads the saved text.
 */
export type SampleProjectEdits = {
  /** The text of a file in the editor, or `undefined` for a path that is no file of the project. */
  text(path: string): string | undefined;
  /** The saved text of a file, or `undefined` for a path that is no file of the project. */
  savedText(path: string): string | undefined;
  /** Sets the text of a file in the editor, as typing does. Another path changes nothing. */
  setText(path: string, text: string): void;
  /** Saves a file: its text in the editor becomes its saved text. */
  save(path: string): void;
  /** Writes a file as a program does: the text is its saved text and its text in the editor. */
  writeFile(path: string, text: string): void;
  /** Whether the text of a file in the editor differs from its saved text. */
  isUnsaved(path: string): boolean;
  /** Whether the text of a file, in the editor or saved, differs from the text it started with. */
  isModified(path: string): boolean;
  /** Gives every file the text it started with, in the editor and saved. */
  reset(): void;
  /** Calls the listener with the path of each file whose text in the editor changes, until the returned function runs. */
  subscribe(listener: (path: string) => void): () => void;
  /**
   * Calls the listener with the path of each file whose saved text changes, and whether a reset
   * changed it, until the returned function runs.
   */
  subscribeSaves(listener: (path: string, reset: boolean) => void): () => void;
};

type Texts = { editor: ReadonlyMap<string, string>; saved: ReadonlyMap<string, string> };

export function createSampleProjectEdits(
  files: readonly SampleFile[] = sampleFiles,
): SampleProjectEdits & { texts(): Texts; subscribeTexts(listener: () => void): () => void } {
  const originalTexts = new Map(files.map(({ path, text }) => [path, text]));
  // Replaced at each change, so a reader can tell a change by comparing two of them.
  let texts: Texts = { editor: originalTexts, saved: originalTexts };
  const editListeners = new Set<(path: string) => void>();
  const saveListeners = new Set<(path: string, reset: boolean) => void>();
  const textsListeners = new Set<() => void>();

  /** Sets the texts that are given, and tells the listeners of each that changed. */
  const change = (path: string, next: { editor?: string; saved?: string }, reset = false) => {
    if (!originalTexts.has(path)) return;
    const { editor = texts.editor.get(path), saved = texts.saved.get(path) } = next;
    const edited = editor !== texts.editor.get(path);
    const written = saved !== texts.saved.get(path);
    if (editor === undefined || saved === undefined || (!edited && !written)) return;
    texts = {
      editor: edited ? new Map(texts.editor).set(path, editor) : texts.editor,
      saved: written ? new Map(texts.saved).set(path, saved) : texts.saved,
    };
    for (const listener of textsListeners) listener();
    if (edited) for (const listener of editListeners) listener(path);
    if (written) for (const listener of saveListeners) listener(path, reset);
  };

  const subscribeTo =
    <Listener>(listeners: Set<Listener>) =>
    (listener: Listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    };

  return {
    texts: () => texts,
    text: (path) => texts.editor.get(path),
    savedText: (path) => texts.saved.get(path),
    setText: (path, text) => change(path, { editor: text }),
    save: (path) => change(path, { saved: texts.editor.get(path) }),
    writeFile: (path, text) => change(path, { editor: text, saved: text }),
    isUnsaved: (path) => texts.editor.get(path) !== texts.saved.get(path),
    isModified: (path) =>
      texts.editor.get(path) !== originalTexts.get(path) ||
      texts.saved.get(path) !== originalTexts.get(path),
    reset: () => {
      for (const [path, text] of originalTexts) change(path, { editor: text, saved: text }, true);
    },
    subscribe: subscribeTo(editListeners),
    subscribeSaves: subscribeTo(saveListeners),
    subscribeTexts: subscribeTo(textsListeners),
  };
}

const edits = createSampleProjectEdits();

/** The edits of the page's one sample project. */
export const sampleProjectEdits: SampleProjectEdits = edits;

/** The edits of the page's sample project, for a component that draws again at each change. */
export function useSampleProjectEdits(): SampleProjectEdits {
  useSyncExternalStore(edits.subscribeTexts, edits.texts, edits.texts);
  return edits;
}

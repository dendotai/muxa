import { type Program, type ProgramLine, running, type ScreenState } from "../simulated-screen";
import { buildTimeApp } from "./build-time-app.gen";
import { editLines } from "./edit-lines";
import type { SampleProjectEdits } from "./edits";
import { sampleFiles } from "./files";
import type { LiveApp } from "./live-app";
import { type Preview, runtimeOf } from "./preview";
import {
  type AppError,
  type AppScript,
  appDir,
  firstDrawError,
  type LoadedApp,
  loadApp,
} from "./run-app";

/** An error of the shop's script, with the saved text of the file that it names, if it names one. */
export type ShownError = { kind: "compile" | "runtime"; error: AppError; source?: string };

function errorStore() {
  let error: ShownError | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => error,
    set(next: ShownError | undefined) {
      if (next === error) return;
      error = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const shopPaths = sampleFiles
  .map(({ path }) => path)
  .filter((path) => path.startsWith(`${appDir}/`));

const originalTexts = new Map(sampleFiles.map(({ path, text }) => [path, text]));

type Screen = {
  get(): ScreenState;
  dispatch(action: { type: "print"; lines: ProgramLine[] }): void;
};

/**
 * The shop as the visitor's saved files make it: its errors, and the link from a save of a file in
 * `web/src` to the preview and to the line the web server prints.
 */
export function createLiveShop({
  edits,
  preview,
  screen,
}: {
  edits: Pick<SampleProjectEdits, "savedText" | "subscribeSaves">;
  preview: Preview;
  screen: Screen;
}) {
  const runtime = runtimeOf(preview);
  const programs = (): Record<Program, boolean> => running(screen.get());
  const webRuns = () => programs().web;
  /** The error the preview shows over the shop, if any. A visitor closes it, and a page that is not served shows none. */
  const shownError = errorStore();
  /** The error the shop's files have now, shown or not: one that keeps them from compiling, or the last one their script threw. */
  const shopError = errorStore();

  /** The saved texts of the shop's files, as one text that differs after any save of one. */
  const shopTexts = () => shopPaths.map((path) => edits.savedText(path)).join("\0");

  const shownOf = (kind: ShownError["kind"], error: AppError): ShownError => ({
    kind,
    error,
    source: error.file === undefined ? undefined : edits.savedText(error.file),
  });

  /** An error the script threw as it ran. The shop on screen is the last one that drew. */
  function onRuntimeError(error: AppError) {
    const shown = shownOf("runtime", error);
    shopError.set(shown);
    shownError.set(shown);
  }

  /** What the shop's files are as scripts: the files `web/src/App.tsx` reaches, and the `App` or the error. */
  type Compiled = { files: string[] } & (LoadedApp | { error: AppError; kind: ShownError["kind"] });

  /** The scripts of the texts as the visitor saved them. The compiler loads with the first save. */
  async function compiledShop(): Promise<Compiled> {
    const run = (script: AppScript): Compiled => {
      const files = Object.keys(script.modules);
      const error = firstDrawError(script, runtime);
      if (error) return { files, error, kind: "runtime" };
      const loaded = loadApp(script, runtime);
      return "error" in loaded ? { files, ...loaded, kind: "runtime" } : { files, ...loaded };
    };
    const saved = edits.savedText;
    if (shopPaths.every((path) => saved(path) === originalTexts.get(path))) {
      return run(buildTimeApp.script);
    }
    const { compileApp } = await import("./compile-app");
    const compiled = compileApp(saved);
    return "error" in compiled ? { files: [], ...compiled, kind: "compile" } : run(compiled.script);
  }

  /**
   * Follows the saves of the files in `web/src` until the returned function is called. The shop is
   * compiled at each save, and the web server prints one line for each state of the saved texts
   * that differs from the last it printed for: the hot reload of the edited file when the shop
   * compiles and `web/src/App.tsx` reaches that file, the error when it does not compile. With the
   * web server stopped, the open page hears of no edit, as a page that lost its server.
   */
  function followSaves(liveApp: LiveApp): () => void {
    let edit = 0;
    let printedFor = shopTexts();
    /** The error of the texts as they are, which a page load shows again */
    let compileError: ShownError | undefined;

    const compile = (path: string) => {
      const mine = ++edit;
      const texts = shopTexts();
      compiledShop().then(
        (compiled) => {
          // Older texts that compiled later are no longer the files
          if (mine !== edit) return;
          const failed = "error" in compiled && compiled.kind === "compile";
          compileError = failed ? shownOf("compile", compiled.error) : undefined;
          const shown = "error" in compiled ? shownOf(compiled.kind, compiled.error) : undefined;
          shopError.set(shown);
          if (webRuns()) {
            const printing = failed ? JSON.stringify(compiled.error) : texts;
            if (printing !== printedFor) {
              printedFor = printing;
              const outcome = failed
                ? { compiled: false as const, error: compiled.error }
                : { compiled: true as const };
              if (failed || compiled.files.includes(path)) {
                screen.dispatch({
                  type: "print",
                  lines: editLines(path, running(screen.get()), outcome),
                });
              }
            }
            shownError.set(shown);
          }
          if (!("error" in compiled)) liveApp.compiled(compiled);
        },
        // The compiler did not load, so the page keeps the script it has
        () => {},
      );
    };
    // The preview hears of a reset of the files by its own reset
    const unsubscribeEdits = edits.subscribeSaves((path, reset) => {
      if (shopPaths.includes(path) && !reset) compile(path);
    });
    let { resets } = preview.get();
    const unsubscribePreview = preview.subscribe(() => {
      // A reset: the files have the texts they started with, and no line follows for them
      if (preview.get().resets !== resets) {
        resets = preview.get().resets;
        edit += 1;
        printedFor = shopTexts();
        compileError = undefined;
        shopError.set(undefined);
        shownError.set(undefined);
        return;
      }
      if (!preview.get().served) shownError.set(undefined);
      else if (compileError) shownError.set(compileError);
    });
    return () => {
      unsubscribeEdits();
      unsubscribePreview();
    };
  }

  return { runtime, webRuns, shownError, shopError, onRuntimeError, followSaves };
}

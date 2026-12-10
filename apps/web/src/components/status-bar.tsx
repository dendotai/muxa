import { useSyncExternalStore } from "react";
import { projectRunner, runDevCommand } from "@/runners";
import { placeAt } from "@/sample-project/code-frame";
import { fileKind, languageNames } from "@/sample-project/file-kind";
import {
  isFirstSampleProject,
  resetSampleProject,
  subscribeSampleProject,
} from "@/sample-project/reset";
import { processCounts, simulatedScreen } from "@/simulated-screen";
import { Icon } from "./editor-window-icons";
import { pageTour } from "./page-tour";
import { useShopError } from "./preview";
import { saveItem } from "./status-bar-items";

/** The caret of the open file: where it stands in the text, and where its selection began. */
export type Caret = { at: number; anchor: number };

function processesText({ running, stopped }: { running: number; stopped: number }): string {
  if (running + stopped === 0) return "no processes";
  if (stopped === 0) return `${running} running`;
  return running === 0 ? `${stopped} stopped` : `${running} running, ${stopped} stopped`;
}

function caretText(text: string, { at, anchor }: Caret): string {
  const { line, column } = placeAt(text, at);
  const selected = Math.abs(at - anchor);
  return `Ln ${line}, Col ${column}${selected ? ` (${selected} selected)` : ""}`;
}

/**
 * The bar under the window's panes, as a desktop editor has it: the errors of the shop's files and
 * the processes on its left, the caret, the indent and the language of the open file, its save and
 * the reset of the sample project on its right. An item that reacts is a button, and any other is text.
 */
export function StatusBar({
  openFile,
  caret,
  onOpenFile,
  onSave,
  onFocusScreen,
}: {
  openFile: { path: string; text: string; unsaved: boolean } | undefined;
  caret: Caret;
  onOpenFile: (path: string, line?: number, column?: number) => void;
  onSave: (path: string) => void;
  onFocusScreen: () => void;
}) {
  const error = useShopError();
  const screen = useSyncExternalStore(
    simulatedScreen.subscribe,
    simulatedScreen.get,
    simulatedScreen.get,
  );
  const first = useSyncExternalStore(
    subscribeSampleProject,
    isFirstSampleProject,
    isFirstSampleProject,
  );
  const runner = useSyncExternalStore(
    projectRunner.subscribe,
    projectRunner.get,
    projectRunner.get,
  );
  // The terminal holds one process, the command that runs the three, and none while it waits at its prompt
  const processes = runner.stream
    ? runner.stream.prompt
      ? processesText({ running: 0, stopped: 0 })
      : runDevCommand
    : processesText(processCounts(screen));
  const errorFile = error?.file;
  const save = saveItem(openFile);
  const kind = openFile && fileKind(openFile.path);
  const language = kind && languageNames[kind];
  const errors = (
    <>
      <Icon name="error" />
      {error ? 1 : 0}
    </>
  );

  return (
    <div className="status-bar">
      {errorFile === undefined ? (
        <span className="status-item" data-failed={error ? true : undefined}>
          {errors}
          <span className="visually-hidden">{error ? " error" : " errors"}</span>
        </span>
      ) : (
        <button
          type="button"
          className="status-item"
          data-failed
          aria-label="1 error, go to it"
          onClick={() => onOpenFile(errorFile, error?.line, error?.column)}
        >
          {errors}
        </button>
      )}
      <button
        type="button"
        className="status-item"
        data-item="processes"
        aria-label={`${processes}, go to the terminal`}
        onClick={onFocusScreen}
      >
        {processes}
      </button>
      <span className="status-gap" />
      {openFile && (
        <>
          <span className="status-item" data-item="caret">
            {caretText(openFile.text, caret)}
          </span>
          <span className="status-item" data-item="indent">
            Spaces: 2
          </span>
          <span className="status-item" data-item="language">
            {language}
          </span>
        </>
      )}
      <button
        type="button"
        className="status-item"
        aria-label={save.name}
        aria-disabled={!save.enabled}
        onClick={openFile && save.enabled ? () => onSave(openFile.path) : undefined}
      >
        <Icon name="save" />
        Save
      </button>
      <button
        type="button"
        className="status-item"
        data-item="reset"
        aria-label="Reset the sample project"
        aria-disabled={first}
        onClick={
          first
            ? undefined
            : () => {
                pageTour.end();
                resetSampleProject();
              }
        }
      >
        <Icon name="discard" />
        Reset
      </button>
    </div>
  );
}

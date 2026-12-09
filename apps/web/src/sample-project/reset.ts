import { commandLine } from "../command-line";
import { isFirstScreen, simulatedScreen } from "../simulated-screen";
import { sampleProjectEdits } from "./edits";
import { sampleFiles } from "./files";
import type { Preview } from "./preview";
import { shopPreview } from "./shop-preview";

/** Every store a visitor changes as they try the sample project. */
export type SampleProjectStores = {
  edits: Pick<typeof sampleProjectEdits, "reset" | "isModified" | "subscribe" | "subscribeSaves">;
  commandLine: Pick<typeof commandLine, "reset" | "isFirst" | "subscribe">;
  preview: Pick<Preview, "reset" | "isFirst" | "subscribe">;
  screen: Pick<typeof simulatedScreen, "reset" | "get" | "subscribe">;
};

const pageStores: SampleProjectStores = {
  edits: sampleProjectEdits,
  commandLine,
  preview: shopPreview,
  screen: simulatedScreen,
};

/** Whether the files, the command line, the shop and the screen are as the page first showed them. */
export function isFirstSampleProject(stores: SampleProjectStores = pageStores): boolean {
  return (
    !sampleFiles.some(({ path }) => stores.edits.isModified(path)) &&
    stores.commandLine.isFirst() &&
    stores.preview.isFirst() &&
    isFirstScreen(stores.screen.get())
  );
}

/**
 * Makes the sample project as the page first showed it: every file with the text it started with,
 * in the editor and saved,
 * the first command, the shop's first page with its first database, and the screen of a new start.
 * The screen comes last, so nothing that the other three print on their way stays on it.
 */
export function resetSampleProject(stores: SampleProjectStores = pageStores): void {
  stores.edits.reset();
  stores.commandLine.reset();
  stores.preview.reset();
  stores.screen.reset();
}

/** Calls `listener` after each change of any of the stores, until the returned function is called. */
export function subscribeSampleProject(
  listener: () => void,
  stores: SampleProjectStores = pageStores,
): () => void {
  const ends = [
    stores.edits.subscribe(listener),
    stores.edits.subscribeSaves(listener),
    stores.commandLine.subscribe(listener),
    stores.preview.subscribe(listener),
    stores.screen.subscribe(listener),
  ];
  return () => {
    for (const end of ends) end();
  };
}

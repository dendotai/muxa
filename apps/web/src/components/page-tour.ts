import { projectRunner } from "@/runners";
import { sampleProjectEdits } from "@/sample-project/edits";
import { resetSampleProject } from "@/sample-project/reset";
import { shopPreview } from "@/sample-project/shop-preview";
import { simulatedScreen } from "@/simulated-screen";
import { createTour } from "@/tour/tour";
import type { VisitorTarget } from "@/tour/virtual-visitor";
import { liveShop } from "./preview";

// The open file is the editor window's own state, so the window gives the tour its way to open one.
let openFile: (path: string) => void = () => {};

/** Opens a file of the sample project in the editor, as a press on its row of the tree does. */
export function openFileInEditor(path: string) {
  openFile(path);
}

/** Sets what the tour calls to open a file in the editor. */
export function setTourFileOpener(open: (path: string) => void) {
  openFile = open;
}

// The caret is the editor's too.
let placeCaret: (path: string, offset: number) => void = () => {};

/** Sets what the tour calls to put the editor's caret at a place of a file's text. */
export function setTourCaretPlacer(place: (path: string, offset: number) => void) {
  placeCaret = place;
}

/** The link or the button of the running shop that the virtual visitor presses, if the shop's page has it now. */
export function shopElement(target: VisitorTarget): HTMLElement | undefined {
  const page = document
    .querySelector(".preview-page")
    // The prerendered copy of the first page is inert, and the running shop draws beside it
    ?.shadowRoot?.querySelector(".page:not([inert])");
  const product = (id: string) => page?.querySelector<HTMLElement>(`a[href="/products/${id}"]`);
  switch (target.type) {
    case "product":
      return product(target.productId) ?? undefined;
    case "back":
      return page?.querySelector<HTMLElement>('a[href="/"]') ?? undefined;
    case "add":
      return product(target.productId)?.closest("li")?.querySelector("button") ?? undefined;
  }
}

/** The tour of the page's editor window, on the page's stores and the browser's timer. */
export const pageTour = createTour({
  stores: {
    reset: () => resetSampleProject(),
    runner: projectRunner,
    edits: sampleProjectEdits,
    preview: shopPreview,
    screen: simulatedScreen,
    pressInShop: (target) => shopElement(target)?.click(),
    openFile: (path) => openFile(path),
    placeCaret: (path, offset) => placeCaret(path, offset),
    subscribeCompiles: liveShop.subscribeCompiles,
  },
  timer: {
    set: (run, milliseconds) => setTimeout(run, milliseconds),
    clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
});

import { createDemoPlayer } from "@/demo/player";
import { demoSteps } from "@/demo/steps";
import { sampleProjectEdits } from "@/sample-project/edits";
import { resetSampleProject } from "@/sample-project/reset";
import { shopPreview } from "@/sample-project/shop-preview";
import { simulatedScreen } from "@/simulated-screen";

// The open file is the editor window's own state, so the window gives the demo its way to open one.
let openFile: (path: string) => void = () => {};

/** Sets what the demo calls to open a file in the editor. */
export function setDemoFileOpener(open: (path: string) => void) {
  openFile = open;
}

/** The demo of the page's editor window, on the page's stores and the browser's timer. */
export const pageDemo = createDemoPlayer({
  steps: demoSteps,
  stores: {
    reset: () => resetSampleProject(),
    preview: shopPreview,
    pressAddToCart: (productId) =>
      document
        .querySelector(".preview-page")
        // The prerendered copy of the first page is inert, and the running shop draws beside it
        ?.shadowRoot?.querySelector(`.page:not([inert]) a[href="/products/${productId}"]`)
        ?.closest("li")
        ?.querySelector("button")
        ?.click(),
    screen: simulatedScreen,
    edits: sampleProjectEdits,
    openFile: (path) => openFile(path),
  },
  timer: {
    set: (run, milliseconds) => setTimeout(run, milliseconds),
    clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
  reducedMotion: () => matchMedia("(prefers-reduced-motion: reduce)").matches,
});

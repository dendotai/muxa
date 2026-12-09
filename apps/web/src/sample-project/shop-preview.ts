import { running, simulatedScreen } from "../simulated-screen";
import { createPreview } from "./preview";

/** The preview of the page: its requests go to the programs of the simulated screen, which print them there. */
export const shopPreview = createPreview({
  running: () => running(simulatedScreen.get()),
  print: (lines) => simulatedScreen.dispatch({ type: "print", lines }),
  firstPagePrinted: true,
});

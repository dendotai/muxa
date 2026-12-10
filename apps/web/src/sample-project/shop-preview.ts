import { projectRunner } from "../runners";
import { createPreview } from "./preview";

/** The preview of the page: its requests go to the programs of the sample project, which print them under the runner that runs them. */
export const shopPreview = createPreview({
  running: projectRunner.running,
  print: projectRunner.print,
  firstPagePrinted: true,
});

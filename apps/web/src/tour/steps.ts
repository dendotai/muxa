import type { Runner } from "../runners";

/** The part of the editor window a step is about, for a page too narrow to show every part at once. */
export type TourPart = "preview" | "terminal";

/** One step of the tour: what its message box says, and what the window shows while it does. */
export type TourStep = {
  title: string;
  /** Left out by the last step, which lists the things to try in its place */
  text?: string;
  /** The text from the moment the step's request has failed, so the visitor knows the error is the one the tour meant */
  textAfterFailure?: string;
  /** The text of the button that goes on to the next step; the last step has none */
  button?: string;
  /** What runs the sample project during the step */
  runner: Runner;
  /** The process of the muxa screen that is selected as the step begins */
  tabName?: string;
  /** Whether the virtual visitor's fourth press on `+` fails in the step, after which it only loads pages */
  failsOnce?: boolean;
  /** Whether the virtual visitor stands still from that failure on, so no new line moves the printed ones */
  restsAfterFailure?: boolean;
  /** Whether the virtual visitor of the shop acts during the step */
  virtualVisitor: boolean;
  part: TourPart;
};

export const tourSteps: TourStep[] = [
  {
    title: "Using concurrently",
    text: "api, web and db all log into one terminal. Someone is adding mugs to the cart, and the fourth one is about to fail. Try to catch the error as it scrolls by.",
    textAfterFailure:
      "There it was. The shop says it could not add the mug, and the reason is somewhere in these lines, between everything else. Can you find it?",
    button: "Switch to muxa",
    runner: "concurrently",
    failsOnce: true,
    virtualVisitor: true,
    part: "terminal",
  },
  {
    title: "Using muxa",
    text: "Same project, same clicks. Each service now has its own tab. This one is api: watch the fourth mug fail again, with its error and stack trace in one piece.",
    textAfterFailure:
      "The fourth mug failed again. This time the request, its error and the stack trace stand together, with nothing between them.",
    button: "Next: web",
    runner: "muxa",
    tabName: "api:dev",
    failsOnce: true,
    restsAfterFailure: true,
    virtualVisitor: true,
    part: "terminal",
  },
  {
    title: "The web tab",
    text: "The web server logs every page the visitor opens. Save a file in web/src later, and Vite's hot reload shows up here.",
    button: "Next: db",
    runner: "muxa",
    tabName: "web:dev",
    virtualVisitor: true,
    part: "terminal",
  },
  {
    title: "The db tab",
    text: "Postgres knew the reason all along: the cart allows 3 of one product, and the api never checks. Under concurrently these three lines were lost between api and web.",
    button: "Finish",
    runner: "muxa",
    tabName: "db",
    virtualVisitor: true,
    part: "terminal",
  },
  { title: "Your turn", runner: "muxa", virtualVisitor: false, part: "preview" },
];

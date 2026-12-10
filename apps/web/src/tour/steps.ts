import type { Runner } from "../runners";

/** The part of the editor window a step is about, for a page too narrow to show every part at once. */
export type TourPart = "preview" | "terminal";

/** One step of the tour: what its message box says, and what the window shows while it does. */
export type TourStep = {
  title: string;
  /** Left out by the last step, which lists the things to try in its place */
  text?: string;
  /** The text of the button that goes on to the next step; the last step has none */
  button?: string;
  /** What runs the sample project during the step */
  runner: Runner;
  /** The process of the muxa screen that is selected as the step begins */
  tabName?: string;
  /** Whether the message waits until the virtual visitor's request has failed and printed */
  waitsForFailure?: boolean;
  /** Whether the virtual visitor stands still from that failure on, so no new line moves the printed ones */
  restsAfterFailure?: boolean;
  /** Whether the virtual visitor of the shop acts during the step */
  virtualVisitor: boolean;
  part: TourPart;
};

export const tourSteps: TourStep[] = [
  {
    title: "This is concurrently.",
    text: "Three services print into one stream. A visitor just pressed + and the request failed. Find its lines below.",
    button: "Now with muxa",
    runner: "concurrently",
    waitsForFailure: true,
    virtualVisitor: true,
    part: "terminal",
  },
  {
    title: "Same project, one muxa command.",
    text: "Each service has its own tab. This is api: the failed request and its error, with nothing between.",
    button: "Next: web",
    runner: "muxa",
    tabName: "api:dev",
    waitsForFailure: true,
    restsAfterFailure: true,
    virtualVisitor: true,
    part: "terminal",
  },
  {
    title: "The web server's tab.",
    text: "Page loads and hot reloads, and nothing else.",
    button: "Next: db",
    runner: "muxa",
    tabName: "web:dev",
    virtualVisitor: true,
    part: "terminal",
  },
  {
    title: "The database's tab.",
    text: "The constraint that refused the request. Under concurrently these lines stood between the others.",
    button: "Finish",
    runner: "muxa",
    tabName: "db",
    virtualVisitor: true,
    part: "terminal",
  },
  { title: "Your turn.", runner: "muxa", virtualVisitor: false, part: "preview" },
];

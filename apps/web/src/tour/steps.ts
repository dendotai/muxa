import type { Runner } from "../runners";

/** The part of the editor window a step is about, for a page too narrow to show every part at once. */
export type TourPart = "editor" | "preview" | "terminal";

/** One step of the tour: what its message box says, and what the window shows while it does. */
export type TourStep = {
  title: string;
  /** Left out by the last step, which lists the things to try in its place */
  text?: string;
  /** The text from the moment the step's request has failed, so the visitor knows the error is the one the tour meant */
  textAfterFailure?: string;
  /** The text of the button that goes on to the next step; the last step has none */
  button?: string;
  /** What runs the sample project during the step; nothing runs in a step that names none */
  runner?: Runner;
  /** The process of the muxa screen that is selected as the step begins */
  tabName?: string;
  /** Whether the virtual visitor's fourth press on `+` fails in the step, after which it only loads pages */
  failsOnce?: boolean;
  /** Whether the virtual visitor stands still from that failure on, so no new line moves the printed ones */
  restsAfterFailure?: boolean;
  /** Whether the virtual visitor of the shop acts during the step */
  virtualVisitor: boolean;
  /** The line of the root `package.json` that the step's message box leaves in sight */
  lineInSight?: number;
  part: TourPart;
};

/** The line of the root `package.json` that holds the `dev` script. */
const devScriptLine = 5;

export const tourSteps: TourStep[] = [
  {
    title: "The project",
    text: "A small shop in one repo. api is a Node server, web is a Vite app, and Postgres runs in Docker from compose.yaml. Local development needs all three running at once.",
    button: "Start them with concurrently",
    virtualVisitor: false,
    lineInSight: devScriptLine,
    part: "preview",
  },
  {
    title: "Using concurrently",
    text: "bun run dev starts all three, and every line they print lands in this one terminal. A customer is adding mugs to the cart, and the fourth one is about to fail. Try to catch the error as it scrolls by.",
    textAfterFailure:
      "There it was. The shop says it could not add the mug, and the reason is somewhere in these lines, between everything else. Can you find it?",
    button: "Switch to muxa",
    runner: "concurrently",
    failsOnce: true,
    virtualVisitor: true,
    lineInSight: devScriptLine,
    part: "terminal",
  },
  {
    title: "One line changed",
    text: "Ctrl-C stopped concurrently, and the dev script is now a muxa command. -s api dev runs the dev script of the api package, -s web dev does the same for web, and -c runs any command, here Postgres, with db as its tab name.",
    button: "Run it",
    virtualVisitor: false,
    lineInSight: devScriptLine,
    part: "editor",
  },
  {
    title: "Using muxa",
    text: "Same project, same customer. Each service now has its own tab, and this one is api. Watch the fourth mug fail again.",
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
    text: "The web server logs every page the customer opens. Save a file in web/src later, and Vite's hot reload shows up here.",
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

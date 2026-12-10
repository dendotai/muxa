import type { ScreenAction } from "../simulated-screen";

/** The part of the editor window a step changes, for a window too small to show every part at once. */
export type DemoPart = "editor" | "preview" | "screen";

/** One act of the demo. Each is an act a visitor can do, and goes through the store call theirs goes through. */
export type DemoAct =
  /** The Reset item of the status bar */
  | { type: "reset" }
  /** A click on a link of the shop */
  | { type: "open-page"; path: string }
  /** The preview's back button */
  | { type: "page-back" }
  /** The preview's reload button */
  | { type: "page-reload" }
  /** The request a button of the shop sends, as the shop's `api` function sends it */
  | { type: "request"; method: string; path: string; body?: unknown }
  /** A key of the simulated screen */
  | { type: "key"; action: ScreenAction }
  /** A click on a process of the simulated screen's list */
  | { type: "select-process"; tabName: string }
  /** A click on a file of the tree */
  | { type: "open-file"; path: string }
  /** Typing `text` into a file, right after the first `after` of its text */
  | { type: "type"; path: string; after: string; text: string }
  /** Cmd+S, for this file */
  | { type: "save"; path: string };

export type DemoStep = {
  /** The one sentence the window's title bar shows during the step */
  caption: string;
  part?: DemoPart;
  acts: DemoAct[];
};

const headerPath = "web/src/components/Header.tsx";
const addMug: DemoAct = { type: "request", method: "POST", path: "/api/cart", body: { id: "mug" } };

export const demoSteps: DemoStep[] = [
  {
    caption: "One command runs the api, the web server and the database.",
    part: "screen",
    acts: [{ type: "reset" }],
  },
  {
    caption: "Open a product: web and api print each request.",
    part: "preview",
    acts: [{ type: "open-page", path: "/products/mug" }],
  },
  {
    caption: "Stop the database.",
    part: "screen",
    // The list of products first, which a page load shows only while the database runs. Then the keys j, j and x
    acts: [
      { type: "page-back" },
      { type: "key", action: { type: "select-next" } },
      { type: "key", action: { type: "select-next" } },
      { type: "key", action: { type: "stop" } },
    ],
  },
  {
    caption: "The shop cannot add to the cart, and api prints why.",
    part: "screen",
    acts: [addMug, { type: "select-process", tabName: "api:dev" }],
  },
  {
    caption: "Start it again, and the cart works.",
    part: "preview",
    acts: [
      { type: "select-process", tabName: "db" },
      // The key r
      { type: "key", action: { type: "restart" } },
      addMug,
      // The request went past the shop's own script, so only a page load shows the cart it filled
      { type: "page-reload" },
      { type: "select-process", tabName: "api:dev" },
    ],
  },
  {
    caption: "Edit a file and save: the page updates, and web prints the hot reload.",
    part: "editor",
    acts: [
      { type: "open-file", path: headerPath },
      { type: "type", path: headerPath, after: "<strong>Shop", text: ", edited live" },
      { type: "select-process", tabName: "web:dev" },
      { type: "save", path: headerPath },
    ],
  },
  { caption: "Now you try. Everything here reacts.", acts: [] },
];

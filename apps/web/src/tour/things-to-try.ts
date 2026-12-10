export type ThingToTry =
  | "save-shop-file"
  | "request-without-database"
  | "restart-database"
  | "copy-output";

/** A text with the names of files and keys in it, which the page draws as code. A file's name opens that file in the editor at a press. */
export type ThingText = (string | { code: string; opensFile?: string })[];

/** What the last step of the tour offers the visitor to try, in the order it lists them. */
export const thingsToTry: { id: ThingToTry; text: ThingText }[] = [
  {
    id: "save-shop-file",
    text: [
      "Edit ",
      { code: "components/Header.tsx", opensFile: "web/src/components/Header.tsx" },
      " and save it: the shop updates",
    ],
  },
  {
    id: "request-without-database",
    text: [
      "Select ",
      { code: "db" },
      " and stop it with ",
      { code: "x" },
      ", then press + in the shop",
    ],
  },
  { id: "restart-database", text: ["Start it again with ", { code: "r" }] },
  { id: "copy-output", text: ["Drag over a tab's output and copy it with ", { code: "c" }] },
];

/** What the visitor did, as the stores tell it. */
export type VisitorDeed =
  /** A save of a file in `web/src`, after which the shop compiled */
  | { type: "shop-file-saved" }
  /** A request of the shop's page */
  | { type: "request"; databaseRuns: boolean }
  /** The database as it is after a change of the muxa screen */
  | { type: "database"; runs: boolean }
  /** A copy of a selection in copy mode */
  | { type: "copied" };

/** Which of the things to try the visitor has done. */
export type Ticks = Record<ThingToTry, boolean>;

export const noTicks: Ticks = {
  "save-shop-file": false,
  "request-without-database": false,
  "restart-database": false,
  "copy-output": false,
};

const withTick = (ticks: Ticks, id: ThingToTry): Ticks =>
  ticks[id] ? ticks : { ...ticks, [id]: true };

/**
 * The ticks after a deed of the visitor; the same ticks when it earns none. The database that runs
 * again counts only after a request that found it stopped.
 */
export function ticksAfter(ticks: Ticks, deed: VisitorDeed): Ticks {
  switch (deed.type) {
    case "shop-file-saved":
      return withTick(ticks, "save-shop-file");
    case "request":
      return deed.databaseRuns ? ticks : withTick(ticks, "request-without-database");
    case "database":
      return deed.runs && ticks["request-without-database"]
        ? withTick(ticks, "restart-database")
        : ticks;
    case "copied":
      return withTick(ticks, "copy-output");
  }
}

export const everyTick = (ticks: Ticks) => thingsToTry.every(({ id }) => ticks[id]);

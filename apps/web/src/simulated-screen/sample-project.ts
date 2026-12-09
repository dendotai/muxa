import { colors, type Row } from "./styled-text";

export const sampleProject = {
  dir: "corner-shop",
  filePaths: [
    "api/src/server.ts",
    "api/package.json",
    "web/src/App.tsx",
    "web/package.json",
    "compose.yaml",
    "package.json",
  ],
  rootPackageJson: `{
  "name": "corner-shop",
  "workspaces": ["api", "web"],
  "scripts": {
    "dev": "muxa -s api dev -s web dev -c 'docker compose up postgres' db"
  }
}`,
} as const;

/** muxa's rule for the process list title: the `processListTitle` setting, else the `name` in `package.json`, else the directory name. */
export function processListTitle(dir: string, rootPackageJson: string | undefined): string {
  let root: unknown;
  try {
    root = JSON.parse(rootPackageJson ?? "");
  } catch {
    return dir;
  }
  if (typeof root !== "object" || root === null) return dir;
  const { name, muxa } = root as { name?: unknown; muxa?: unknown };
  if (typeof muxa === "object" && muxa !== null) {
    const { processListTitle: setting } = muxa as { processListTitle?: unknown };
    if (typeof setting === "string" && setting !== "") return setting;
  }
  if (typeof name === "string" && name.trim() !== "") return name;
  return dir;
}

export const tabNames = ["api:dev", "web:dev", "db"] as const;
export type TabName = (typeof tabNames)[number];

const plain = (text: string): Row => [{ text }];

/** The line `api:dev` prints when it connects to the database, or fails to. */
export function databaseLine(databaseUp: boolean): Row {
  return databaseUp
    ? [
        { text: "db     ", color: colors.statusUp },
        { text: "connected to postgres://localhost:5432/shop" },
      ]
    : [{ text: "error  ", color: colors.failed }, { text: "connect ECONNREFUSED 127.0.0.1:5432" }];
}

export function startLines(tabName: TabName, databaseUp: boolean): Row[] {
  switch (tabName) {
    case "api:dev":
      return [
        [],
        plain("> dev"),
        plain("> tsx watch src/server.ts"),
        [],
        [
          { text: "ready  ", color: colors.statusUp },
          { text: "api listening on http://localhost:3000" },
        ],
        databaseLine(databaseUp),
      ];
    case "web:dev":
      return [
        [],
        plain("> dev"),
        plain("> vite"),
        [],
        [
          { text: "  VITE", color: colors.statusUp },
          { text: "  ready in ", color: colors.dim },
          { text: "312", bold: true },
          { text: " ms" },
        ],
        [],
        [
          { text: "  ➜", color: colors.statusUp },
          { text: "  Local", bold: true },
          { text: ":   " },
          { text: "http://localhost:5173/", color: colors.link },
        ],
      ];
    case "db":
      return [
        plain("LOG:  starting PostgreSQL 18.1"),
        plain('LOG:  listening on IPv4 address "0.0.0.0", port 5432'),
        plain("LOG:  database system is ready to accept connections"),
      ];
  }
}

const request = (path: string, status: string, time: string): Row => [
  { text: "GET    ", color: colors.dim },
  { text: path.padEnd(24) },
  { text: status, color: colors.statusUp },
  { text: time.padStart(7), color: colors.dim },
];

/** The requests `api:dev` has answered by the first frame, so its output is longer than its pane. */
export const firstRequestLines: Row[] = [
  request("/health", "200", "1 ms"),
  request("/products", "200", "12 ms"),
  request("/products/41", "200", "4 ms"),
  request("/products/41/reviews", "200", "9 ms"),
  request("/cart", "200", "3 ms"),
  request("/products?page=2", "200", "11 ms"),
  request("/products/57", "200", "4 ms"),
  request("/cart", "200", "2 ms"),
];

/** Only the database prints as it stops; the real muxa adds no line of its own to a stopped process. */
export function stopLines(tabName: TabName): Row[] {
  return tabName === "db"
    ? [plain("LOG:  received fast shutdown request"), plain("LOG:  database system is shut down")]
    : [];
}

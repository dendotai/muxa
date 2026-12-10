import { colors, type Row } from "./styled-text";

export const sampleProject = {
  dir: "shop",
  filePaths: [
    "api/src/server.ts",
    "api/package.json",
    "web/src/components/Header.tsx",
    "web/src/components/ProductCard.tsx",
    "web/src/hooks/useCart.ts",
    "web/src/hooks/useShop.ts",
    "web/src/pages/CartPage.tsx",
    "web/src/pages/OrderPage.tsx",
    "web/src/pages/ProductList.tsx",
    "web/src/pages/ProductPage.tsx",
    "web/src/api.ts",
    "web/src/App.tsx",
    "web/package.json",
    "compose.yaml",
    "package.json",
  ],
  rootPackageJson: `{
  "name": "shop",
  "workspaces": ["api", "web"],
  "scripts": {
    "dev": "muxa -s api dev -s web dev -c 'docker compose up postgres' db"
  }
}`,
} as const;

/** What a process of the sample project runs: a command, in a package's directory when `dir` names one. */
export type SampleProcess = { tabName: string; command: string; dir?: string };

export const samplePackageDirs = ["api", "web"] as const;
/** The one script of the root `package.json` and of each package */
export const sampleScript = "dev";
/** The service of the sample project's Compose file */
export const sampleComposeService = "postgres";
/** The command a package manager runs a script with; the sample project has no lockfile, so it is npm's. */
export const scriptCommand = (script: string) => `npm run ${script}`;
export const composeServiceCommand = (service: string) => `docker compose up ${service}`;

/** The processes of the `dev` script in the sample project's root `package.json` */
export const firstProcesses: SampleProcess[] = [
  { tabName: "api:dev", command: scriptCommand("dev"), dir: "api" },
  { tabName: "web:dev", command: scriptCommand("dev"), dir: "web" },
  { tabName: "db", command: composeServiceCommand(sampleComposeService) },
];

/** A program of the sample project whose output the page knows */
export type Program = "api" | "web" | "database";

/** The program a process runs when the sample project knows what it prints, whatever its tab name */
export function programOf({ command, dir }: SampleProcess): Program | undefined {
  const words = command.trim().split(/\s+/).join(" ");
  if (words === scriptCommand("dev") && (dir === "api" || dir === "web")) return dir;
  if (words === composeServiceCommand(sampleComposeService) && !dir) return "database";
  return undefined;
}

export const runsDatabase = (process: SampleProcess) => programOf(process) === "database";
export const runsApi = (process: SampleProcess) => programOf(process) === "api";

const plain = (text: string): Row => [{ text }];

/** The line the api prints when it connects to the database, or fails to. */
export function databaseLine(databaseUp: boolean): Row {
  return databaseUp
    ? [
        { text: "db     ", color: colors.statusUp },
        { text: "connected to postgres://localhost:5432/shop" },
      ]
    : [{ text: "error  ", color: colors.failed }, { text: "connect ECONNREFUSED 127.0.0.1:5432" }];
}

/** The most of one product that a line of the cart holds: the database's check constraint `cart_items_quantity_check`. */
export const cartLineLimit = 3;

/** The statement of `api/src/server.ts` that the database refuses for a line of the cart at its limit. */
export const cartLineStatement =
  "UPDATE cart_items SET quantity = quantity + 1 WHERE product_id = $1 RETURNING quantity";

const cartLineError =
  'new row for relation "cart_items" violates check constraint "cart_items_quantity_check"';

/** Where the project is on the developer's disk, as a stack trace names its files. */
const projectPath = "/home/dev/shop";

/** The lines of `api/src/server.ts` that a stack trace of the refused statement names, with their columns. */
export const cartLineErrorPlaces = [
  { name: "rows", line: 9, column: 11 },
  { name: "answer", line: 35, column: 22 },
  { name: "Server.<anonymous>", line: 71, column: 22 },
] as const;

/** What Postgres logs for a statement that its check constraint refuses. */
export function cartLineRefusedLines(productId: string): Row[] {
  return [
    plain(`ERROR:  ${cartLineError}`),
    plain(`DETAIL:  Failing row contains (${productId}, ${cartLineLimit + 1}).`),
    plain(`STATEMENT:  ${cartLineStatement}`),
  ];
}

/** What the api prints for that error: the stack of the error node-postgres throws, as `console.error` writes it. */
export function cartLineErrorLines(): Row[] {
  return [
    [{ text: "error  ", color: colors.failed }, { text: `error: ${cartLineError}` }],
    plain(`    at ${projectPath}/node_modules/pg-pool/index.js:45:11`),
    plain("    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)"),
    ...cartLineErrorPlaces.map(({ name, line, column }) =>
      plain(`    at async ${name} (${projectPath}/api/src/server.ts:${line}:${column})`),
    ),
  ];
}

/** The lines the api's own program prints each time it starts. */
function apiReadyLines(databaseUp: boolean): Row[] {
  return [
    [
      { text: "ready  ", color: colors.statusUp },
      { text: "api listening on http://localhost:3000" },
    ],
    databaseLine(databaseUp),
  ];
}

/** What `tsx watch` prints when a file of the api changes, and the api's lines as it starts again. */
export function apiRestartLines(file: string, databaseUp: boolean): Row[] {
  return [
    [
      { text: "[tsx]", color: colors.link },
      { text: " change in " },
      { text: `./${file}`, color: colors.statusUp },
      { text: " Restarting...", color: colors.key },
    ],
    ...apiReadyLines(databaseUp),
  ];
}

/** The line Vite prints when it sends a changed module to the open page. `file` is a path from the web package's directory. */
export function hotReloadLine(file: string): Row {
  return [
    { text: "[vite]", color: colors.link, bold: true },
    { text: " (client) ", color: colors.dim },
    { text: "hmr update ", color: colors.statusUp },
    { text: `/${file}`, color: colors.dim },
  ];
}

/** The line Vite prints for a module it cannot compile. */
export function compileErrorLine(
  file: string,
  { message, line, column }: { message: string; line?: number; column?: number },
): Row {
  const place = [file, line, column].filter((part) => part !== undefined).join(":");
  return [{ text: `[vite] Internal server error: ${place}: ${message}`, color: colors.failed }];
}

/** What the `dev` script of each package runs. */
export const devScripts = { api: "tsx watch src/server.ts", web: "vite" } as const;

/** The lines a program prints itself each time it starts, under any runner. */
export function programStartLines(program: Program, databaseUp: boolean): Row[] {
  switch (program) {
    case "api":
      return apiReadyLines(databaseUp);
    case "web":
      return [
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
    case "database":
      return [
        plain("LOG:  starting PostgreSQL 18.1"),
        plain('LOG:  listening on IPv4 address "0.0.0.0", port 5432'),
        plain("LOG:  database system is ready to accept connections"),
      ];
  }
}

export function startLines(process: SampleProcess, databaseUp: boolean): Row[] {
  const program = programOf(process);
  switch (program) {
    case "api":
    case "web":
      // What npm prints before it runs a script
      return [
        [],
        plain("> dev"),
        plain(`> ${devScripts[program]}`),
        [],
        ...programStartLines(program, databaseUp),
      ];
    case "database":
      return programStartLines(program, databaseUp);
    // The page knows no output of any other program, so it shows only the command, as a shell echoes it
    case undefined:
      return [[{ text: `$ ${process.command}`, color: colors.dim }]];
  }
}

const statusColor = (status: number) => (status < 400 ? colors.statusUp : colors.failed);

/** The line the api prints for a request it answered. */
export function requestLine(method: string, path: string, status: number): Row {
  return [
    { text: `${method} `, color: colors.dim },
    { text: `${path} ` },
    { text: String(status), color: statusColor(status) },
  ];
}

/** The line the web server prints for a page it served, with the milliseconds it took. */
export function pageLine(path: string, status: number, milliseconds: number): Row {
  return [
    ...requestLine("GET", path, status),
    { text: ` in ${milliseconds}ms`, color: colors.dim },
  ];
}

/** The requests the api has answered by the first frame, so its output is longer than its pane. The last two are those of the page the preview starts with. */
export const firstRequestLines: Row[] = [
  requestLine("GET", "/api/products", 200),
  requestLine("GET", "/api/cart", 200),
  requestLine("GET", "/api/products/notebook", 200),
  requestLine("GET", "/api/cart", 200),
  requestLine("POST", "/api/cart", 201),
  requestLine("DELETE", "/api/cart/notebook", 204),
  requestLine("GET", "/api/products", 200),
  requestLine("GET", "/api/cart", 200),
];

/** The page the web server has served by the first frame: the one the preview starts with. */
export const firstPageLines: Row[] = [pageLine("/", 200, 12)];

/** Only the database prints as it stops; the real muxa adds no line of its own to a stopped process. */
export function stopLines(process: SampleProcess): Row[] {
  return runsDatabase(process)
    ? [plain("LOG:  received fast shutdown request"), plain("LOG:  database system is shut down")]
    : [];
}

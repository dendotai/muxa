import { colors, type Row } from "./styled-text";

/** The directory of the sample project, which the test against the real muxa names its fixture after */
export const sampleProject = { dir: "shop" } as const;

/** What a process of the sample project runs: a command, in a package's directory when `dir` names one. */
export type SampleProcess = { tabName: string; command: string; dir?: string };

/** The service of the sample project's Compose file */
const sampleComposeService = "postgres";
/** The command a package manager runs a script with; the sample project has no lockfile, so it is npm's. */
const scriptCommand = (script: string) => `npm run ${script}`;
const composeServiceCommand = (service: string) => `docker compose up ${service}`;

/** The processes of the screen's one command, `muxa -s api dev -s web dev -c 'docker compose up postgres' db` */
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

/** What the `dev` script of each package runs. */
const devScripts = { api: "tsx watch src/server.ts", web: "vite" } as const;

/** The lines a program prints itself each time it starts, under any runner. */
function programStartLines(program: Program, databaseUp: boolean): Row[] {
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
function requestLine(method: string, path: string, status: number): Row {
  return [
    { text: `${method} `, color: colors.dim },
    { text: `${path} ` },
    { text: String(status), color: statusColor(status) },
  ];
}

/** The line the web server prints for a page it served, with the milliseconds it took. */
function pageLine(path: string, status: number, milliseconds: number): Row {
  return [
    ...requestLine("GET", path, status),
    { text: ` in ${milliseconds}ms`, color: colors.dim },
  ];
}

/** The requests the api has answered by the first frame, so its output is longer than its pane. */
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

/** The page the web server has served by the first frame. */
export const firstPageLines: Row[] = [pageLine("/", 200, 12)];

/** Only the database prints as it stops; the real muxa adds no line of its own to a stopped process. */
export function stopLines(process: SampleProcess): Row[] {
  return runsDatabase(process)
    ? [plain("LOG:  received fast shutdown request"), plain("LOG:  database system is shut down")]
    : [];
}

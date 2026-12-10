import {
  colors,
  devScripts,
  firstPageLines,
  firstRequestLines,
  type Program,
  type ProgramLine,
  programStartLines,
  type Row,
  rowText,
  sampleComposeService,
} from "../simulated-screen";

/** The name concurrently gives each program, from the `-n` of its command. */
export const concurrentlyNames: Record<Program, string> = {
  api: "api",
  web: "web",
  database: "db",
};

/** What the root `dev` script is while concurrently runs the sample project. */
export const concurrentlyCommand = `concurrently -n ${Object.values(concurrentlyNames).join(",")} -c blue,green,yellow 'bun run --cwd api dev' 'bun run --cwd web dev' 'docker compose up ${sampleComposeService}'`;

/** What a developer types to run the root `dev` script. */
export const runDevCommand = "bun run dev";

/** concurrently's prefix of a line: the program's name in square brackets (its docs, `docs/cli/prefixing.md`). */
export const prefixOf = (program: Program) => `[${concurrentlyNames[program]}]`;

/** One line of the terminal: a line of a program, with its prefix, or a line of the shell. */
export type StreamLine = { program?: Program; row: Row };

/** The terminal while concurrently runs: every line of every program in one stream, in the order printed. */
export type Stream = {
  lines: StreamLine[];
  /** Whether the shell waits for a command under the last line */
  prompt: boolean;
};

/** As many lines as a terminal keeps that nobody scrolls back in. */
const keptLineCount = 300;

/** The moment the database started, which its lines count their time from. */
const startedAt = Date.UTC(2026, 0, 31, 9, 30, 0, 398);

/** The process of Postgres that logs a line: the server itself, or the one that serves the api's connection. */
const postgresProcess = (row: Row) => (rowText(row).startsWith("LOG:") ? 1 : 72);

/**
 * A line of the database as the terminal gets it: `docker compose up` names the container before
 * it, and Postgres the time and its process.
 */
function databaseRow(row: Row, milliseconds: number): Row {
  const time = new Date(startedAt + milliseconds).toISOString().replace("T", " ").replace("Z", "");
  return [{ text: `postgres-1  | ${time} UTC [${postgresProcess(row)}] ` }, ...row];
}

const lineOf = (program: Program, row: Row, milliseconds: number): StreamLine => ({
  program,
  row: program === "database" ? databaseRow(row, milliseconds) : row,
});

const shell = (text: string): StreamLine => ({ row: [{ text }] });
/** What bun prints before it runs a script */
const scriptLine = (script: string): Row => [{ text: `$ ${script}`, color: colors.dim }];

/** The terminal before any command: the shell waits at its prompt, and nothing has printed. */
export function waitingTerminal(): Stream {
  return { lines: [], prompt: true };
}

/**
 * The terminal right after `bun run dev` under concurrently: the three programs start at once, so
 * their first lines come mixed, and the lines of the page the preview shows follow.
 */
export function startedStream(): Stream {
  const [starting, listening, ready] = programStartLines("database", true);
  const [vite, blank, local] = programStartLines("web", true);
  const lines: [Program, Row | undefined][] = [
    ["database", [{ text: "Attaching to postgres-1" }]],
    ["api", scriptLine(devScripts.api)],
    ["web", scriptLine(devScripts.web)],
    ["database", starting],
    ["web", vite],
    ["database", listening],
    ["web", blank],
    ["web", local],
    ["database", ready],
    ...programStartLines("api", true).map((row): [Program, Row] => ["api", row]),
    ...firstPageLines.map((row): [Program, Row] => ["web", row]),
    ...firstRequestLines.slice(-2).map((row): [Program, Row] => ["api", row]),
  ];
  return {
    prompt: false,
    lines: [
      shell(`$ ${runDevCommand}`),
      ...lines.flatMap(([program, row], at) => {
        if (!row) return [];
        // What `docker compose up` prints itself has no time of Postgres
        if (program === "database" && at === 0) return [{ program, row }];
        return [lineOf(program, row, at * 4)];
      }),
    ],
  };
}

/** The stream after the programs printed `lines`, `milliseconds` after the start. */
export function printed(stream: Stream, lines: ProgramLine[], milliseconds: number): Stream {
  if (lines.length === 0) return stream;
  const added = lines.map(({ program, row }, at) => lineOf(program, row, milliseconds + at));
  return { ...stream, lines: [...stream.lines, ...added].slice(-keptLineCount) };
}

/** `Ctrl-C`: the terminal echoes it, and the shell has the keys again. concurrently's docs name no line it prints then, so the page prints none. */
export function interrupted(stream: Stream): Stream {
  return { lines: [...stream.lines, shell("^C")], prompt: true };
}

/** A command typed at the shell's prompt and entered. */
export function entered(stream: Stream, command: string): Stream {
  return { lines: [...stream.lines, shell(`$ ${command}`)], prompt: false };
}

/** A line of the stream as plain text, for a reader of the terminal and for tests. */
export function streamLineText({ program, row }: StreamLine): string {
  return program ? `${prefixOf(program)} ${rowText(row)}` : rowText(row);
}

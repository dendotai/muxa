import { OPTIONS } from "@den-ai/muxa/parser";
import { describe, expect, test } from "vitest";
import { explain } from "./explain";

// A flag the explainer gives no short text means what `muxa --help` says of it
const help = (long: string) => OPTIONS.find((option) => option.long === long)?.description;

const meanings = (command: string) => {
  const result = explain(command);
  if (result.kind === "error") throw new Error(result.error);
  return result.words.map(({ text, meaning }) => [text, meaning]);
};

test("--dry-run of a migrate changes nothing", () => {
  expect(meanings("muxa migrate --dry-run").at(-1)).toEqual(["--dry-run", "Changes nothing"]);
});

const tabNames = (command: string) => {
  const result = explain(command);
  if (result.kind !== "start") throw new Error(`Not a start: ${result.kind}`);
  return result.tabNames;
};

describe("a start", () => {
  test("passes over an empty word, which muxa ignores", () => {
    expect(meanings("muxa '' 'npm test' ''")).toEqual([
      ["muxa", ""],
      ["", ""],
      ["npm test", "A command, in its own tab"],
      ["", ""],
    ]);
  });

  test.each([
    ["tcp:5432", "Ready when port 5432 answers"],
    ["http://localhost:3000", "Ready when http://localhost:3000 answers with 2xx or 3xx"],
    ["log:Listening", "Ready when a line of output contains Listening"],
    ["cmd:pg_isready", "Ready when the command exits with 0"],
    ["file:dist/index.js", "Ready when dist/index.js exists"],
  ])("says when --ready %s passes", (check, meaning) => {
    expect(meanings(`muxa -c 'npm run dev' --ready ${check}`).at(-1)).toEqual([check, meaning]);
  });

  test("names the tab after the last part of the package, or the whole of one with none", () => {
    expect(tabNames("muxa -s packages/api dev -s / dev")).toEqual(["api:dev", "/:dev"]);
  });

  test("--dry-run belongs to no process, in any place", () => {
    const flag = ["--dry-run", "Shows what would start, without starting it"];
    expect(meanings("muxa --dry-run 'npm test'")[1]).toEqual(flag);
    expect(meanings("muxa -c 'npm test' web --dry-run")).toEqual([
      ["muxa", ""],
      ["-c", "Runs any command"],
      ["npm test", "The command"],
      ["web", "The tab name"],
      flag,
    ]);
  });

  test("each word of a process gets its meaning, and the option's text from muxa --help", () => {
    expect(meanings("muxa -s backend dev api -c 'docker compose up' db")).toEqual([
      ["muxa", ""],
      ["-s", "Runs a package's script"],
      ["backend", "The package"],
      ["dev", "The script"],
      ["api", "The tab name"],
      ["-c", "Runs any command"],
      ["docker compose up", "The command"],
      ["db", "The tab name"],
    ]);
  });

  test("each process gets the tab name muxa gives it", () => {
    expect(
      tabNames(
        "muxa -s @myapp/backend dev -s . build -w apps/mobile 'npx expo start' -d postgres -i POSTGRES_PASSWORD=pw ghcr.io/acme/db:16 -c 'npm test'",
      ),
    ).toEqual(["backend:dev", ".:build", "mobile", "postgres", "db", "npm test"]);
  });

  test("a second process of one name shows with its number, as in the process list", () => {
    expect(tabNames("muxa -c a web -c b web -c c web")).toEqual(["web", "web (2)", "web (3)"]);
  });

  test("basic mode gives each word its own tab", () => {
    expect(meanings("muxa 'npm run dev' 'npm test'")).toEqual([
      ["muxa", ""],
      ["npm run dev", "A command, in its own tab"],
      ["npm test", "A command, in its own tab"],
    ]);
    expect(tabNames("muxa 'npm run dev' 'npm test'")).toEqual(["npm run dev", "npm test"]);
  });

  test("--dep and --ready belong to the process before them", () => {
    const command =
      "muxa -d postgres db --ready tcp:5432 -s backend dev api --dep db --ready http://localhost:3000/health";
    expect(meanings(command).slice(4, 6)).toEqual([
      ["--ready", "Sets when the process counts as ready"],
      ["tcp:5432", "Ready when port 5432 answers"],
    ]);
    expect(meanings(command).slice(10)).toEqual([
      ["--dep", "Starts the process once another one is ready"],
      ["db", "The tab it waits for"],
      ["--ready", "Sets when the process counts as ready"],
      [
        "http://localhost:3000/health",
        "Ready when http://localhost:3000/health answers with 2xx or 3xx",
      ],
    ]);
    expect(tabNames(command)).toEqual(["db", "api"]);
  });

  test("the env values of an image come before it", () => {
    expect(meanings("muxa -i A=1 B=2 postgres:16")).toEqual([
      ["muxa", ""],
      ["-i", "Runs a Docker image"],
      ["A=1", "An environment variable of the container"],
      ["B=2", "An environment variable of the container"],
      ["postgres:16", "The Docker image"],
    ]);
  });

  test("-k stops every process when one exits", () => {
    expect(meanings("muxa -k 'npm run server'")[1]).toEqual([
      "-k",
      "Stops every process when one exits",
    ]);
  });
});

describe("a command that starts nothing", () => {
  test.each([
    ["muxa logs web -f", "Prints the output of web and keeps following it"],
    ["muxa logs web", "Prints the output of web"],
    ["muxa restart web", "Restarts web"],
    ["muxa stop web", "Stops web"],
    ["muxa start web", "Starts web"],
    ["muxa ws", "Lists the packages of the workspace"],
    ["muxa clean -y", "Deletes the log files from every directory where muxa ran"],
    ["muxa check", "Lists the scripts that muxa migrate would replace"],
    ["muxa migrate", "Converts scripts that run several processes to muxa commands"],
    ["muxa --help", "Prints the help"],
    ["muxa", "Opens the screen of the running processes, or prints the help if there are none"],
    ["muxa -V", "Prints the version"],
  ])("%s: %s", (command, does) => {
    expect(explain(command)).toMatchObject({ kind: "other", does });
  });

  test("its words get their meanings", () => {
    expect(meanings("muxa logs web -f")).toEqual([
      ["muxa", ""],
      ["logs", "Prints a process's output"],
      ["web", "The tab name"],
      ["-f", help("--follow")],
    ]);
  });
});

describe("a command muxa rejects", () => {
  test.each([
    ["muxa 'npm run dev' -s api dev", "Cannot mix basic and advanced arguments"],
    ["muxa -s backend", "Option -s requires a script name after package identifier"],
    ["muxa -c 'npm run dev' web extra", "Unexpected argument: extra"],
    ["muxa -c x --ready https://x", expect.stringContaining("Unknown ready check")],
  ])("%s shows the parser's error", (command, error) => {
    expect(explain(command)).toMatchObject({ kind: "error", error });
  });

  test("a command for another program", () => {
    expect(explain("npm run dev")).toMatchObject({
      kind: "error",
      error: "A muxa command starts with muxa",
    });
  });

  test.each([
    ["muxa -c x web --dep nosuch", "No process 'nosuch' to depend on. Processes: web"],
    ["muxa -c x a --dep b -c y b --dep a", "a and b wait on each other"],
  ])("%s shows the error muxa stops with before anything starts", (command, error) => {
    expect(explain(command)).toMatchObject({ kind: "error", error });
  });

  test("a command whose quote is open", () => {
    expect(explain("muxa -c 'npm run")).toMatchObject({
      kind: "error",
      error: "The command ends inside a quote or after a backslash",
    });
  });

  test("an empty line", () => {
    expect(explain("  ")).toMatchObject({
      kind: "error",
      error: "A muxa command starts with muxa",
    });
  });
});

describe("where each word is typed", () => {
  test("a quoted word keeps its quotes, and each word its first character", () => {
    const result = explain(`muxa  -c "npm run dev" web`);
    expect(result.words.map(({ typed, start }) => [typed, start])).toEqual([
      ["muxa", 0],
      ["-c", 6],
      ['"npm run dev"', 9],
      ["web", 23],
    ]);
  });

  test("a rejected command still has its words, for the field to show", () => {
    expect(explain("muxa -s backend").words.map(({ typed }) => typed)).toEqual([
      "muxa",
      "-s",
      "backend",
    ]);
  });

  test("each word has the colour of its kind, and the words of one process one group", () => {
    const result = explain("muxa -d postgres db -s api dev web --dep db -k");
    if (result.kind !== "start") throw new Error(result.kind);
    expect(result.words.map(({ typed, kind, group }) => [typed, kind, group])).toEqual([
      ["muxa", "program", undefined],
      ["-d", "flag", 0],
      ["postgres", "package", 0],
      ["db", "tab-name", 0],
      ["-s", "flag", 1],
      ["api", "package", 1],
      ["dev", "run", 1],
      ["web", "tab-name", 1],
      ["--dep", "flag", 2],
      ["db", "tab-name", 2],
      ["-k", "flag", 3],
    ]);
  });
});

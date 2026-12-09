import { describe, expect, it } from "vitest";
import { type CommandLineReading, firstCommandLine, readCommandLine } from "./command-line";

const tabNames = (reading: CommandLineReading) =>
  "processes" in reading ? reading.processes.map(({ tabName }) => tabName) : undefined;
const errorOf = (text: string) => {
  const reading = readCommandLine(text);
  return "error" in reading ? reading.error : undefined;
};
const otherOf = (text: string) => {
  const reading = readCommandLine(text);
  return "other" in reading ? reading.other : undefined;
};
const doesText = (reading: CommandLineReading) =>
  reading.words.map(({ text, kind, does }) => [
    text,
    kind,
    does?.map((part) => (typeof part === "string" ? part : `\`${part.code}\``)).join(""),
  ]);

describe("the processes of a command line", () => {
  it("are api:dev, web:dev and db for the first command line", () => {
    expect(readCommandLine(firstCommandLine)).toMatchObject({
      processes: [
        { tabName: "api:dev", command: "npm run dev", dir: "api" },
        { tabName: "web:dev", command: "npm run dev", dir: "web" },
        { tabName: "db", command: "docker compose up postgres" },
      ],
    });
  });

  it("have no web:dev without -s web dev", () => {
    const reading = readCommandLine('muxa -s api dev -c "docker compose up postgres" db');
    expect(tabNames(reading)).toEqual(["api:dev", "db"]);
  });

  it("take the name after a command as the tab name", () => {
    const reading = readCommandLine(
      'muxa -s api dev backend -s web dev -c "docker compose up postgres" db',
    );
    expect(tabNames(reading)).toEqual(["backend", "web:dev", "db"]);
    expect(reading).toMatchObject({ processes: [{ command: "npm run dev", dir: "api" }, {}, {}] });
  });

  it("get muxa's default tab name for each flag and for basic mode", () => {
    expect(
      tabNames(
        readCommandLine(
          "muxa -c 'npm test' -s . dev -s ./web dev -w api 'npx tsc -w' -w . ls -d postgres -i A=1 ghcr.io/acme/cache:1.2",
        ),
      ),
    ).toEqual(["npm test", ".:dev", "web:dev", "api", "corner-shop", "postgres", "cache"]);
    expect(tabNames(readCommandLine("muxa 'npm run dev' -k htop"))).toEqual([
      "npm run dev",
      "htop",
    ]);
  });

  it("keep two processes with one tab name, as muxa does after its question", () => {
    expect(tabNames(readCommandLine("muxa -s api dev -s api dev"))).toEqual(["api:dev", "api:dev"]);
  });

  it("run the Compose service of the sample project as the command of the first command line does", () => {
    expect(readCommandLine("muxa -d postgres db")).toMatchObject({
      processes: [{ tabName: "db", command: "docker compose up postgres" }],
    });
  });
});

describe("a wrong command line", () => {
  it.each([
    ["muxa -s api", "Option -s requires a script name after package identifier"],
    ["muxa -c", "Option -c requires a command"],
    ["muxa -x", "Unknown option '-x'"],
    ["muxa 'npm run dev' -c htop", "Cannot mix basic and advanced arguments"],
    ["muxa -s api dev web extra", "Unexpected argument: extra"],
    ["muxa -k", "-k needs at least one process to run"],
    ["muxa logs", "muxa logs needs a process name. To run a program named logs, use: muxa -c logs"],
  ])("%s gives muxa's own error text", (text, error) => {
    expect(readCommandLine(text)).toEqual({
      words: expect.arrayContaining([{ text: "muxa", start: 0, kind: "program" }]),
      error,
    });
  });

  it("explains no word", () => {
    expect(readCommandLine("muxa -s api").words.filter(({ does }) => does)).toEqual([]);
  });

  it("gets the page's text when it does not start with muxa, or is not finished", () => {
    expect(errorOf("")).toBe("The command starts with muxa.");
    expect(errorOf("npm run dev")).toBe("The command starts with muxa.");
    expect(errorOf('muxa -c "docker compose up')).toBe(
      "The command ends inside a quote or after a backslash.",
    );
    expect(errorOf("muxa -c htop\\")).toBe("The command ends inside a quote or after a backslash.");
  });

  it("gets the page's text for a package, a script or a Compose service the sample project lacks", () => {
    expect(errorOf("muxa -s admin dev")).toBe(
      "The sample project has no package admin. Its packages are api and web.",
    );
    expect(errorOf("muxa -w admin ls")).toBe(
      "The sample project has no package admin. Its packages are api and web.",
    );
    expect(errorOf("muxa -s api build")).toBe(
      "The package api of the sample project has no script build. Its script is dev.",
    );
    expect(errorOf("muxa -s . test")).toBe(
      "The root package.json of the sample project has no script test. Its script is dev.",
    );
    expect(errorOf("muxa -d redis")).toBe(
      "The Compose file of the sample project has no service redis. Its service is postgres.",
    );
  });
});

describe("a command line that starts no process", () => {
  const only = " The page simulates only a start.";

  it.each([
    ["muxa", "prints its help"],
    ["muxa --help", "prints its help"],
    ["muxa -s api dev -h", "prints its help"],
    ["muxa -V", "prints its version number"],
    ["muxa workspaces", "lists the packages of the directory"],
    ["muxa ws", "lists the packages of the directory"],
    ["muxa clean -y", "deletes its log files"],
    ["muxa migrate", "replaces the scripts that start several processes with muxa commands"],
    ["muxa check", "lists the scripts that muxa migrate would replace"],
    ["muxa logs api", "prints the output of the process api"],
    ["muxa logs api -f", "prints the output, and each new line, of the process api"],
    ["muxa restart web:dev", "restarts the process web:dev"],
    ["muxa stop db", "stops the process db"],
    ["muxa start db", "starts the process db"],
  ])("%s says what the real muxa does", (text, does) => {
    expect(otherOf(text)).toBe(`The real muxa ${does}.${only}`);
    expect(readCommandLine(text).words.filter(({ does: explained }) => explained)).toEqual([]);
  });
});

describe("the explained words", () => {
  it("are the words, kinds and texts of the first command line", () => {
    expect(doesText(readCommandLine(firstCommandLine))).toEqual([
      ["muxa", "program", undefined],
      ["-s", "flag", "Runs a script of a package."],
      ["api", "package", "The package."],
      ["dev", "run", "The script. Its tab name is `api:dev`."],
      ["-s", "flag", "A second script."],
      ["web", "package", "The package."],
      ["dev", "run", "The script. Its tab name is `web:dev`."],
      ["-c", "flag", "Runs any command."],
      ['"docker compose up postgres"', "run", "The command, in quotes."],
      ["db", "tab-name", "Its tab name."],
    ]);
  });

  it("name where each word starts in the text as typed, with its quotes", () => {
    expect(
      readCommandLine("  muxa   -c 'a b'\"c\" x\\ y  ").words.map(({ text, start }) => [
        text,
        start,
      ]),
    ).toEqual([
      ["muxa", 2],
      ["-c", 9],
      ["'a b'\"c\"", 12],
      ["x\\ y", 21],
    ]);
  });

  it("say that a script with a name sets no tab name, and call a third script another", () => {
    expect(doesText(readCommandLine("muxa -s api dev a -s web dev -s . dev")).slice(1)).toEqual([
      ["-s", "flag", "Runs a script of a package."],
      ["api", "package", "The package."],
      ["dev", "run", "The script."],
      ["a", "tab-name", "Its tab name."],
      ["-s", "flag", "A second script."],
      ["web", "package", "The package."],
      ["dev", "run", "The script. Its tab name is `web:dev`."],
      ["-s", "flag", "Another script."],
      [".", "package", "The package."],
      ["dev", "run", "The script. Its tab name is `.:dev`."],
    ]);
  });

  it("cover every flag that starts a process, with -k, --dep and --ready", () => {
    expect(
      doesText(
        readCommandLine(
          "muxa -k -c htop -w api 'npx tsc' -d postgres db --ready tcp:5432 -i A=1 redis:7 --dep db",
        ),
      ).slice(1),
    ).toEqual([
      ["-k", "flag", "Stops every process when one exits."],
      ["-c", "flag", "Runs any command."],
      ["htop", "run", "The command. Its tab name is the command."],
      ["-w", "flag", "Runs any command in the directory of a package."],
      ["api", "package", "The package."],
      ["'npx tsc'", "run", "The command, in quotes. Its tab name is `api`."],
      ["-d", "flag", "Runs a service of the Compose file."],
      ["postgres", "run", "The service."],
      ["db", "tab-name", "Its tab name."],
      ["--ready", "flag", "Says when the process is ready."],
      ["tcp:5432", "run", "The check."],
      ["-i", "flag", "Runs a Docker image."],
      ["A=1", "run", "An env value of its container."],
      ["redis:7", "run", "The image. Its tab name is `redis`."],
      ["--dep", "flag", "Starts the process once another one is ready."],
      ["db", "tab-name", "The tab name of that process."],
    ]);
  });

  it("call each word of basic mode a command", () => {
    expect(doesText(readCommandLine("muxa 'npm run dev' htop")).slice(1)).toEqual([
      ["'npm run dev'", "run", "A command, in quotes. Its tab name is the command."],
      ["htop", "run", "A command. Its tab name is the command."],
    ]);
  });
});

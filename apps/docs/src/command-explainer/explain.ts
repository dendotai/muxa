import {
  dependencyError,
  imageTabName,
  type MuxaOption,
  OPTIONS,
  type ParsedCommand,
  type ParseResult,
  parseArguments,
  type ReadyCheck,
  shellWords,
} from "@den-ai/muxa/parser";

/** The colour class of a word, as the product page's figure colours it */
export type WordKind = "program" | "flag" | "package" | "run" | "tab-name";

/** A word as `shellWords` reads it, and where it is typed: `typed` keeps its quotes */
export interface TypedWord {
  text: string;
  typed: string;
  start: number;
}

export interface ExplainedWord extends TypedWord {
  /** Empty for a word the figure does not explain */
  meaning: string;
  kind: WordKind;
  /**
   * The words of one process share it, and so do the words of one `-k`, `--dep` or `--ready`,
   * counted from 0 in the command's order; `muxa` has none
   */
  group?: number;
}

export type Explanation =
  | { kind: "start"; words: ExplainedWord[]; tabNames: string[] }
  | { kind: "other"; words: ExplainedWord[]; does: string }
  | { kind: "error"; words: TypedWord[]; error: string };

/** A word's meaning before its place in the typed text is known */
type Meaning = Omit<ExplainedWord, keyof TypedWord>;

type Verb = Extract<ParseResult, { kind: "verb" }>["verb"];

const optionOf = (word: string) =>
  OPTIONS.find((option) => option.long === word || option.short === word);

/**
 * What a flag does, in the product page's short words: a figure line holds one, and the text of
 * `muxa --help` is too long for it. A flag the product page does not explain keeps its help text.
 */
const FLAG_TEXTS: Partial<Record<MuxaOption["long"], string>> = {
  "--command": "Runs any command",
  "--script": "Runs a package's script",
  "--workspace": "Runs any command in a package's directory",
  "--docker-compose": "Runs a Compose service",
  "--image": "Runs a Docker image",
  "--kill-others": "Stops every process when one exits",
  "--dry-run": "Shows what would start, without starting it",
  "--dep": "Starts the process once another one is ready",
  "--ready": "Sets when the process counts as ready",
};

const flagText = (option: MuxaOption) => FLAG_TEXTS[option.long] ?? option.description;

const VERB_TEXTS: Record<Verb, string> = {
  logs: "Prints a process's output",
  restart: "Restarts a process",
  stop: "Stops a process",
  start: "Starts a stopped process",
};

const wordCount = (text: string) => shellWords(text).length;

/**
 * Where each word of `shellWords` is in the text. A character between two words is one after
 * which a new word could start, so the answer follows muxa's own rule for quotes and backslashes.
 */
export function typedWords(text: string): TypedWord[] {
  const ranges: { start: number; end: number }[] = [];
  for (let index = 0; index < text.length; index++) {
    const upTo = text.slice(0, index + 1);
    if (wordCount(`${upTo}x`) > wordCount(upTo)) continue;
    const last = ranges.at(-1);
    if (last?.end === index) last.end = index + 1;
    else ranges.push({ start: index, end: index + 1 });
  }
  const words = shellWords(text);
  return ranges.map(({ start, end }, i) => ({
    text: words[i] as string,
    typed: text.slice(start, end),
    start,
  }));
}

/** A shell waits for more input after such a line: a quote is open, or a backslash ends it */
const isUnfinished = (text: string) => text !== "" && wordCount(`${text} x`) === wordCount(text);

/** What muxa reads a command as: the meaning of each word and the tab names of the processes it starts */
export function explain(command: string): Explanation {
  const typed = typedWords(command);
  const error = (text: string): Explanation => ({ kind: "error", words: typed, error: text });
  const [first, ...args] = typed.map(({ text }) => text);
  if (first !== "muxa") return error("A muxa command starts with muxa");
  if (isUnfinished(command)) return error("The command ends inside a quote or after a backslash");

  let parsed: ParseResult;
  try {
    parsed = parseArguments(args);
  } catch (thrown) {
    return error((thrown as Error).message);
  }
  const placed = (meanings: Meaning[]): ExplainedWord[] =>
    typed.map((word, i) => ({ ...word, ...(meanings[i] as Meaning) }));

  if (parsed.kind === "start") {
    // muxa checks the `--dep` names after its parser, before anything starts
    const depError = dependencyError(
      parsed.commands.map((process) => ({
        typed: tabNameOf(process),
        deps: process.deps ?? [],
        label: labelOf(process),
      })),
    );
    if (depError) return error(depError);
    return {
      kind: "start",
      words: placed([{ meaning: "", kind: "program" }, ...startMeanings(args, parsed.commands)]),
      tabNames: numberedNames(parsed.commands.map(tabNameOf)),
    };
  }

  const does =
    args.length === 0
      ? "Opens the screen of the running processes, or prints the help if there are none"
      : whatItDoes(parsed);
  const subcommand = parsed.kind === "verb" ? VERB_TEXTS[parsed.verb] : does;
  return {
    kind: "other",
    does,
    words: placed([
      { meaning: "", kind: "program" },
      ...args.map((text, i): Meaning => {
        const option = optionOf(text);
        if (option?.long === "--dry-run")
          return { meaning: "Changes nothing", kind: "flag", group: 0 };
        if (option) return { meaning: flagText(option), kind: "flag", group: 0 };
        if (i === 0) return { meaning: subcommand, kind: "flag", group: 0 };
        return { meaning: "The tab name", kind: "tab-name", group: 0 };
      }),
    ]),
  };
}

/**
 * The meanings of the words of a start, read beside the parser's processes: the parser accepted
 * the words, so each process option is followed by the parts that process holds, in the order the
 * parser read them
 */
function startMeanings(args: string[], commands: ParsedCommand[]): Meaning[] {
  const meanings: Meaning[] = [];
  let process = -1;
  let group = -1;
  const take = (meaning: string, kind: WordKind) => meanings.push({ meaning, kind, group });

  while (meanings.length < args.length) {
    const word = args[meanings.length] as string;
    // muxa ignores an empty word
    if (word === "") {
      take("", "run");
      continue;
    }
    const option = optionOf(word);
    group++;
    if (option?.long === "--kill-others" || option?.long === "--dry-run") {
      take(flagText(option), "flag");
    } else if (option?.long === "--dep") {
      take(flagText(option), "flag");
      take("The tab it waits for", "tab-name");
    } else if (option?.long === "--ready") {
      take(flagText(option), "flag");
      const { ready } = commands[process] as ParsedCommand;
      take(readyMeaning(ready as ReadyCheck), "run");
    } else {
      process++;
      const parsed = commands[process] as ParsedCommand;
      if (option) {
        take(flagText(option), "flag");
        for (const [meaning, kind] of partMeanings(parsed)) take(meaning, kind);
        if (parsed.name) take("The tab name", "tab-name");
      } else {
        // Basic mode: each word is a command of its own
        take("A command, in its own tab", "run");
      }
    }
  }
  return meanings;
}

/** The meanings of a process's parts after its option, in the order muxa reads them */
function partMeanings(process: ParsedCommand): [string, WordKind][] {
  switch (process.type) {
    case "command":
      return [["The command", "run"]];
    case "script":
      return [
        ["The package", "package"],
        ["The script", "run"],
      ];
    case "workspace":
      return [
        ["The package", "package"],
        ["The command, run in the package's directory", "run"],
      ];
    case "compose":
      return [["The Compose service", "package"]];
    case "image":
      return [
        ...process.env.map((): [string, WordKind] => [
          "An environment variable of the container",
          "run",
        ]),
        ["The Docker image", "package"],
      ];
  }
}

function readyMeaning(check: ReadyCheck): string {
  if ("tcp" in check) return `Ready when port ${check.tcp} answers`;
  if ("http" in check) return `Ready when ${check.http} answers with 2xx or 3xx`;
  if ("log" in check) return `Ready when a line of output contains ${check.log}`;
  if ("cmd" in check) return "Ready when the command exits with 0";
  return `Ready when ${check.file} exists`;
}

/** muxa takes the package's directory name, which only the workspace knows, so this takes the last part of the identifier */
const packageDirName = (target: string) =>
  target === "." ? "." : (target.split("/").filter(Boolean).at(-1) ?? target);

function tabNameOf(process: ParsedCommand): string {
  if (process.name) return process.name;
  switch (process.type) {
    case "command":
      return process.command;
    case "script":
      return `${packageDirName(process.target)}:${process.script}`;
    case "workspace":
      return packageDirName(process.target);
    case "compose":
      return process.service;
    case "image":
      return imageTabName(process.image);
  }
}

/** How muxa names one of two processes of one name; muxa also names a package's directory, which only the workspace knows */
function labelOf(process: ParsedCommand): string {
  switch (process.type) {
    case "command":
      return process.command;
    case "script":
      return `${process.script} in ${process.target}`;
    case "workspace":
      return `${process.command} in ${process.target}`;
    case "compose":
      return process.service;
    case "image":
      return process.image;
  }
}

/** The process list shows the second and later of one name with their number, as `web (2)` */
function numberedNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} (${count})`;
  });
}

function whatItDoes(parsed: Exclude<ParseResult, { kind: "start" }>): string {
  switch (parsed.kind) {
    case "help":
      return "Prints the help";
    case "version":
      return "Prints the version";
    case "workspaces":
      return "Lists the packages of the workspace";
    case "clean":
      return "Deletes the log files from every directory where muxa ran";
    case "migrate":
      return parsed.dryRun
        ? "Lists the scripts that muxa migrate would replace"
        : "Converts scripts that run several processes to muxa commands";
    case "verb":
      switch (parsed.verb) {
        case "logs":
          return parsed.follow
            ? `Prints the output of ${parsed.process} and keeps following it`
            : `Prints the output of ${parsed.process}`;
        case "restart":
          return `Restarts ${parsed.process}`;
        case "stop":
          return `Stops ${parsed.process}`;
        case "start":
          return `Starts ${parsed.process}`;
      }
  }
}

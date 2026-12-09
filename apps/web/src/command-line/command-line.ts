import {
  type ParsedCommand,
  ParseError,
  type ParseResult,
  parseArguments,
  type StartCommand,
} from "../../../../packages/muxa/src/parser";
import { shellWords } from "../../../../packages/muxa/src/shell";
import {
  composeServiceCommand,
  type SampleProcess,
  sampleComposeService,
  samplePackageDirs,
  sampleProject,
  sampleScript,
  scriptCommand,
} from "../simulated-screen";

export type WordKind = "program" | "flag" | "package" | "run" | "tab-name";

/** What a word does, as parts of one text; a `code` part is a name as typed */
export type Does = (string | { code: string })[];

/** A word of the command line as typed, quotes included, from the character `start`. A word with no `does` is not explained. */
export type Word = { text: string; start: number; kind?: WordKind; does?: Does };

export type CommandLineReading = { words: Word[] } & (
  | { processes: SampleProcess[] }
  /** Why the command starts nothing: muxa's own text, or the page's for what only the page checks */
  | { error: string }
  /** What a command that starts no process does in the real muxa */
  | { other: string }
);

export const firstCommandLine = 'muxa -s api dev -s web dev -c "docker compose up postgres" db';

const wordCount = (text: string) => shellWords(text).length;

/**
 * Where each word of `shellWords` is in the text. A character between two words is one after which
 * a new word could start, so the answer follows muxa's own rule for quotes and backslashes.
 */
function wordRanges(text: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (let index = 0; index < text.length; index++) {
    const upTo = text.slice(0, index + 1);
    if (wordCount(`${upTo}x`) > wordCount(upTo)) continue;
    const last = ranges.at(-1);
    if (last?.end === index) last.end = index + 1;
    else ranges.push({ start: index, end: index + 1 });
  }
  return ranges;
}

/** A shell waits for more input after such a line: a quote is open, or a backslash ends it */
const isUnfinished = (text: string) => text !== "" && wordCount(`${text} x`) === wordCount(text);

const isKillOthers = (word: string) => word === "-k" || word === "--kill-others";

type Explained = { kind: WordKind; does: Does };

/** The text of the flag that starts the `count`th process of one type */
function flagDoes(count: number, first: string, further: string): Does {
  if (count === 0) return [first];
  return [count === 1 ? `A second ${further}.` : `Another ${further}.`];
}

const flagTexts: Record<ParsedCommand["type"], [first: string, further: string]> = {
  script: ["Runs a script of a package.", "script"],
  command: ["Runs any command.", "command"],
  workspace: ["Runs any command in the directory of a package.", "command in a package"],
  compose: ["Runs a service of the Compose file.", "Compose service"],
  image: ["Runs a Docker image.", "image"],
};

/** The text of the last part of a process: it sets the tab name when no name follows it */
function lastPart(text: string, process: SampleProcess, command: ParsedCommand): Does {
  if (command.name) return [text];
  if (command.type === "command") return [`${text} Its tab name is the command.`];
  return [`${text} Its tab name is `, { code: process.tabName }, "."];
}

/**
 * What each word after `muxa` is, in the order the parser read them: the words of each process it
 * returned, with `-k`, `--dep` and `--ready` between them. Undefined when the words do not end
 * where the processes do, so that no word gets the text of another.
 */
function explainedWords(
  argv: string[],
  quoted: boolean[],
  { commands }: StartCommand,
  processes: SampleProcess[],
): (Explained | undefined)[] | undefined {
  const explained: (Explained | undefined)[] = argv.map(() => undefined);
  // In basic mode every word but `-k` is one command
  const basic =
    argv.filter((word) => word !== "" && !isKillOthers(word)).length === commands.length;
  let index = 0;
  const take = (kind: WordKind, does: Does) => {
    explained[index++] = { kind, does };
  };
  const commandDoes = (noun: string) => (quoted[index] ? `${noun}, in quotes.` : `${noun}.`);
  const takeOptions = () => {
    for (let word = argv[index]; word !== undefined; word = argv[index]) {
      if (word === "") index++;
      else if (isKillOthers(word)) take("flag", ["Stops every process when one exits."]);
      else if (word === "--dep") {
        take("flag", ["Starts the process once another one is ready."]);
        take("tab-name", ["The tab name of that process."]);
      } else if (word === "--ready") {
        take("flag", ["Says when the process is ready."]);
        take("run", ["The check."]);
      } else break;
    }
  };

  const counts = new Map<ParsedCommand["type"], number>();
  for (const [at, command] of commands.entries()) {
    const process = processes[at];
    if (!process) return undefined;
    takeOptions();
    if (basic) {
      take("run", lastPart(commandDoes("A command"), process, command));
      continue;
    }
    const count = counts.get(command.type) ?? 0;
    counts.set(command.type, count + 1);
    take("flag", flagDoes(count, ...flagTexts[command.type]));
    switch (command.type) {
      case "script":
        take("package", ["The package."]);
        take("run", lastPart("The script.", process, command));
        break;
      case "command":
        take("run", lastPart(commandDoes("The command"), process, command));
        break;
      case "workspace":
        take("package", ["The package."]);
        take("run", lastPart(commandDoes("The command"), process, command));
        break;
      case "compose":
        take("run", lastPart("The service.", process, command));
        break;
      case "image":
        for (const _ of command.env) take("run", ["An env value of its container."]);
        take("run", lastPart("The image.", process, command));
        break;
    }
    if (command.name) take("tab-name", ["Its tab name."]);
  }
  takeOptions();
  return index === argv.length ? explained : undefined;
}

/** The directory of a package of the sample project, as `-s` and `-w` name it; `.` is the root */
function packageDir(target: string): string | undefined {
  if (target === ".") return ".";
  const dir = target.replace(/^\.\//, "");
  return samplePackageDirs.find((known) => known === dir);
}

/** The tab name of an image: the last part of its name, with no tag or digest */
function imageTabName(image: string): string {
  const [fullName = image] = image.split("@");
  const [name] = fullName.slice(fullName.lastIndexOf("/") + 1).split(":");
  return name || image;
}

/**
 * The process a parsed command starts in the sample project, with muxa's default tab name (ADR
 * 0005) when the command gives none, or the page's text on why the sample project cannot start it.
 */
function sampleProcess(command: ParsedCommand): SampleProcess | { error: string } {
  switch (command.type) {
    case "command":
      return { tabName: command.name || command.command, command: command.command };
    case "script":
    case "workspace": {
      const dir = packageDir(command.target);
      if (!dir) {
        return {
          error: `The sample project has no package ${command.target}. Its packages are ${samplePackageDirs.join(" and ")}.`,
        };
      }
      const inRoot = dir === ".";
      if (command.type === "script" && command.script !== sampleScript) {
        return {
          error: `${inRoot ? "The root package.json" : `The package ${dir}`} of the sample project has no script ${command.script}. Its script is ${sampleScript}.`,
        };
      }
      const run =
        command.type === "script"
          ? { tabName: `${dir}:${command.script}`, command: scriptCommand(command.script) }
          : { tabName: inRoot ? sampleProject.dir : dir, command: command.command };
      return { ...run, ...(command.name && { tabName: command.name }), ...(!inRoot && { dir }) };
    }
    case "compose":
      if (command.service !== sampleComposeService) {
        return {
          error: `The Compose file of the sample project has no service ${command.service}. Its service is ${sampleComposeService}.`,
        };
      }
      return {
        tabName: command.name || command.service,
        command: composeServiceCommand(command.service),
      };
    case "image":
      return {
        tabName: command.name || imageTabName(command.image),
        command: [
          "docker run --rm --init",
          ...command.env.map((value) => `-e ${value}`),
          command.image,
        ].join(" "),
      };
  }
}

/** What a command that starts no process does in the real muxa, from its CLI reference */
function otherDoes(parsed: Exclude<ParseResult, StartCommand>): string {
  switch (parsed.kind) {
    case "help":
      return "prints its help";
    case "version":
      return "prints its version number";
    case "workspaces":
      return "lists the packages of the directory";
    case "clean":
      return "deletes its log files";
    case "migrate":
      return parsed.dryRun
        ? "lists the scripts that muxa migrate would replace"
        : "replaces the scripts that start several processes with muxa commands";
    case "verb": {
      const does = {
        logs: parsed.follow ? "prints the output, and each new line, of" : "prints the output of",
        restart: "restarts",
        stop: "stops",
        start: "starts",
      }[parsed.verb];
      return `${does} the process ${parsed.process}`;
    }
  }
}

/** The command line as muxa reads it: the processes it starts in the sample project, or why it starts none. */
export function readCommandLine(text: string): CommandLineReading {
  const typed = wordRanges(text).map(({ start, end }) => ({ start, text: text.slice(start, end) }));
  const [program, ...argv] = shellWords(text);
  if (program !== "muxa") return { words: typed, error: "The command starts with muxa." };
  const words: Word[] = typed.map((word, index) =>
    index === 0 ? { ...word, kind: "program" } : word,
  );
  if (isUnfinished(text)) {
    return { words, error: "The command ends inside a quote or after a backslash." };
  }

  let parsed: ParseResult;
  try {
    parsed = parseArguments(argv);
  } catch (error) {
    if (error instanceof ParseError) return { words, error: error.message };
    throw error;
  }
  if (parsed.kind !== "start") {
    return {
      words,
      other: `The real muxa ${otherDoes(parsed)}. The page simulates only a start.`,
    };
  }

  const processes: SampleProcess[] = [];
  for (const command of parsed.commands) {
    const process = sampleProcess(command);
    if ("error" in process) return { words, error: process.error };
    processes.push(process);
  }
  const quoted = typed.slice(1).map((word) => /^["']/.test(word.text));
  const explained = explainedWords(argv, quoted, parsed, processes);
  return {
    words: words.map((word, index) => ({ ...word, ...explained?.[index - 1] })),
    processes,
  };
}

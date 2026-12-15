// Command line argument parser for muxa

import { type OptionName, optionOf } from "./options.js";
import { quotedWord, shellWords, shellWrapped } from "./shell.js";

/** The one check of a task's `ready`, as `dekit help config/tasks` lists them, less `sd_notify` */
export type ReadyCheck =
  // `dekit ls` gives a port back as a number
  | { tcp: string | number }
  | { http: string }
  | { log: string }
  | { cmd: string | string[] }
  | { file: string };

/** Each verb acts on one process: `muxa <verb> <process>` */
const VERBS = ["logs", "restart", "stop", "start"] as const;

export interface VerbCall {
  kind: "verb";
  verb: (typeof VERBS)[number];
  process: string;
  /** `logs` prints on as the process writes */
  follow: boolean;
}

/** A first argument that muxa does not run as a command */
export const RESERVED_WORDS = ["workspaces", "ws", "check", "migrate", ...VERBS, "clean"] as const;

export const isReservedWord = (word: string | undefined) =>
  RESERVED_WORDS.find((reserved) => reserved === word);

/** The options of each subcommand that takes any */
const SUBCOMMAND_OPTIONS: Record<"migrate" | "clean", OptionName[]> = {
  migrate: ["--dry-run", "--yes"],
  clean: ["--yes"],
};

/** Whether an argument of a subcommand gives the option */
const gives = (args: string[], option: OptionName) => args.some((arg) => optionOf(arg) === option);

/** The options every process takes */
interface ProcessOptions {
  /** The custom name for the process */
  name?: string;
  /** The tab names of the processes that must be ready before it starts (`--dep`) */
  deps?: string[];
  /** When it counts as ready, so the processes that name it in `--dep` start (`--ready`) */
  ready?: ReadyCheck;
}

/** A command as typed, with `-c` or in basic mode */
export interface PlainCommand extends ProcessOptions {
  type: "command";
  command: string;
}

/** A script of a package (`-s`) */
export interface ScriptCommand extends ProcessOptions {
  type: "script";
  target: string;
  script: string;
}

/** A command in a package's directory (`-w`) */
export interface PackageCommand extends ProcessOptions {
  type: "workspace";
  target: string;
  command: string;
}

/** A Compose service (`-d`) */
export interface ComposeCommand extends ProcessOptions {
  type: "compose";
  service: string;
}

/** A Docker image (`-i`), with the env values of its container, `KEY=value` */
export interface ImageCommand extends ProcessOptions {
  type: "image";
  image: string;
  env: string[];
}

export type ParsedCommand =
  | PlainCommand
  | ScriptCommand
  | PackageCommand
  | ComposeCommand
  | ImageCommand;

/** A command line that starts processes */
export interface StartCommand {
  kind: "start";
  commands: ParsedCommand[];
  /** When one process exits, muxa stops every process (`-k`) */
  killOthers: boolean;
  /** Print what would start, and start nothing */
  dryRun: boolean;
}

/** The one command a command line gives, chosen by its first word */
export type ParseResult =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "workspaces" }
  /** Delete the log files of every directory where muxa ran */
  | { kind: "clean"; yes: boolean }
  | VerbCall
  /** `muxa check` is a migrate with `dryRun` */
  | { kind: "migrate"; dryRun: boolean; yes: boolean }
  | StartCommand;

export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParseError";
  }
}

/** The values after a process option, read in order */
interface OptionValues {
  /** The next value, or a ParseError with this text when it is missing */
  next(missing: string): string;
  /** The `KEY=value` values that come next, possibly none */
  env(): string[];
}

/** An option that adds one process: its values, then an optional tab name */
interface ProcessOption {
  option: OptionName;
  read: (values: OptionValues) => ParsedCommand;
}

const PROCESS_OPTIONS: ProcessOption[] = [
  {
    option: "--command",
    read: (values) => ({ command: values.next("Option -c requires a command"), type: "command" }),
  },
  {
    option: "--script",
    read: (values) => ({
      target: values.next("Option -s requires a package identifier"),
      script: values.next("Option -s requires a script name after package identifier"),
      type: "script",
    }),
  },
  {
    option: "--workspace",
    read: (values) => ({
      target: values.next("Option -w requires a package identifier"),
      command: values.next("Option -w requires a command after package identifier"),
      type: "workspace",
    }),
  },
  {
    option: "--docker-compose",
    read: (values) => ({
      service: values.next("Option -d requires a Compose service"),
      type: "compose",
    }),
  },
  {
    option: "--image",
    read: (values) => {
      const env = values.env();
      const image = values.next(
        env.length > 0
          ? "Option -i requires an image after the env values"
          : "Option -i requires an image",
      );
      return { image, env, type: "image" };
    },
  },
];

/**
 * Parse command line arguments according to muxa spec
 */
export function parseArguments(argv: string[]): ParseResult {
  const helpOrVersion = argv
    .map(optionOf)
    .find((option) => option === "--help" || option === "--version");
  if (helpOrVersion === "--help") return { kind: "help" };
  if (helpOrVersion) return { kind: "version" };

  const reserved = isReservedWord(argv[0]);
  if (reserved) return parseReserved(reserved, argv.slice(1));

  const start = parseProcesses(argv);
  return start.commands.length > 0 ? start : { kind: "help" };
}

/** A command line with no reserved first word: its processes, `-k` and `--dry-run` */
function parseProcesses(argv: string[]): StartCommand {
  const result: StartCommand = { kind: "start", commands: [], killOthers: false, dryRun: false };

  let i = 0;
  let inAdvancedMode = false;

  /** Throws when a process option, `--dep` or `--ready` comes after a bare command (basic mode) */
  const rejectMix = () => {
    if (!inAdvancedMode && result.commands.length > 0) {
      throw new ParseError("Cannot mix basic and advanced arguments");
    }
  };

  while (i < argv.length) {
    const arg = argv[i];
    if (!arg) {
      i++;
      continue;
    }

    const option = optionOf(arg);

    if (option === "--kill-others") {
      result.killOthers = true;
      i++;
      continue;
    }

    if (option === "--dry-run") {
      result.dryRun = true;
      i++;
      continue;
    }

    if (option === "--dep" || option === "--ready") {
      rejectMix();
      const process = result.commands.at(-1);
      if (!process) throw new ParseError(`Option ${arg} must follow a process`);
      const value = valueAt(argv, i + 1);
      if (option === "--dep") {
        if (!value) throw new ParseError("Option --dep requires a tab name");
        process.deps = [...(process.deps ?? []), value];
      } else {
        if (!value) throw new ParseError("Option --ready requires a ready check");
        if (process.ready) throw new ParseError("Option --ready is given twice for one process");
        process.ready = parseReadyCheck(value);
      }
      i += 2;
      continue;
    }

    if (arg.startsWith("--dep")) {
      throw new ParseError(`Unknown option '${arg}'. Did you mean '--dep'?`);
    }

    const processOption = PROCESS_OPTIONS.find((row) => row.option === option);
    if (processOption) {
      rejectMix();
      inAdvancedMode = true;

      i++;
      const process = processOption.read({
        next: (missing) => {
          const value = valueAt(argv, i);
          if (!value) throw new ParseError(missing);
          i++;
          return value;
        },
        env: () => {
          const env: string[] = [];
          for (let value = valueAt(argv, i); value?.includes("="); value = valueAt(argv, i)) {
            env.push(value);
            i++;
          }
          return env;
        },
      });
      const name = valueAt(argv, i);
      if (name) {
        process.name = name;
        i++;
      }
      result.commands.push(process);
      continue;
    }

    const owners = Object.entries(SUBCOMMAND_OPTIONS)
      .filter(([, options]) => option && options.includes(option))
      .map(([word]) => `muxa ${word}`);
    if (owners.length > 0) {
      throw new ParseError(`Option ${arg} works only with ${owners.join(" and ")}`);
    }
    if (arg.startsWith("-")) throw new ParseError(`Unknown option '${arg}'`);

    if (!inAdvancedMode) {
      result.commands.push({
        command: arg,
        type: "command",
      });
      i++;
      continue;
    }

    throw new ParseError(`Unexpected argument: ${arg}`);
  }

  if (result.killOthers && result.commands.length === 0) {
    throw new ParseError("-k needs at least one process to run");
  }
  if (result.dryRun && result.commands.length === 0) {
    throw new ParseError("--dry-run needs at least one process to run");
  }

  return result;
}

function parseReserved(word: (typeof RESERVED_WORDS)[number], args: string[]): ParseResult {
  switch (word) {
    case "workspaces":
    case "ws":
      rejectExtra(args, []);
      return { kind: "workspaces" };
    case "check":
      rejectExtra(args, []);
      return { kind: "migrate", dryRun: true, yes: false };
    case "migrate":
      rejectExtra(args, SUBCOMMAND_OPTIONS.migrate);
      return {
        kind: "migrate",
        dryRun: gives(args, "--dry-run"),
        yes: gives(args, "--yes"),
      };
    case "clean":
      rejectExtra(args, SUBCOMMAND_OPTIONS.clean);
      return { kind: "clean", yes: args.length > 0 };
    case "logs":
    case "restart":
    case "stop":
    case "start":
      return parseVerb(word, args);
  }
}

/** A process's parts and its tab name cannot start with `-`, which is the next flag (ADR 0003) */
function valueAt(argv: string[], i: number): string | undefined {
  const arg = argv[i];
  return arg && !arg.startsWith("-") ? arg : undefined;
}

function rejectExtra(args: string[], options: OptionName[]): void {
  const extra = args.find((arg) => {
    const option = optionOf(arg);
    return !option || !options.includes(option);
  });
  if (extra?.startsWith("-")) throw new ParseError(`Unknown option '${extra}'`);
  if (extra !== undefined) throw new ParseError(`Unexpected argument: ${extra}`);
}

function parseVerb(verb: VerbCall["verb"], args: string[]): VerbCall {
  const isFollow = (arg: string) => verb === "logs" && optionOf(arg) === "--follow";
  const [target, extra] = args.filter((arg) => !isFollow(arg));
  if (!target) {
    throw new ParseError(
      `muxa ${verb} needs a process name. To run a program named ${verb}, use: muxa -c ${verb}`,
    );
  }
  if (target.startsWith("-")) throw new ParseError(`Unknown option '${target}'`);
  if (extra?.startsWith("-")) throw new ParseError(`Unknown option '${extra}'`);
  if (extra !== undefined) throw new ParseError(`Unexpected argument: ${extra}`);
  return { kind: "verb", verb, process: target, follow: args.some(isFollow) };
}

/**
 * The `--ready` value that `parseReadyCheck` reads as `check`, one text for each check dekit runs
 * alike: `dekit ls` gives back a `tcp` port as a number and a `cmd` as its words
 */
export function readyCheckText(check: ReadyCheck): string {
  if ("tcp" in check) return `tcp:${check.tcp}`;
  if ("http" in check) return check.http;
  if ("log" in check) return `log:${check.log}`;
  if ("cmd" in check) {
    const words = shellWords(check.cmd);
    return `cmd:${shellWrapped(words) ?? words.map(quotedWord).join(" ")}`;
  }
  return `file:${check.file}`;
}

/** The server of a `tcp` ready check; with no host, `localhost` */
export interface TcpTarget {
  host?: string;
  port: number;
}

/** `<port>`, `<host>:<port>` or `[<IPv6 address>]:<port>`, or undefined for any other text */
export function tcpTarget(text: string): TcpTarget | undefined {
  const [, ipv6, name, digits] = /^(?:(?:\[([^\]]+)\]|([^:[\]]+)):)?(\d+)$/.exec(text) ?? [];
  const port = Number(digits);
  if (!(port >= 1 && port <= 65535)) return undefined;
  const host = ipv6 ?? name;
  return { ...(host && { host }), port };
}

/** A `--ready` value, in the forms that the error below lists */
function parseReadyCheck(value: string): ReadyCheck {
  if (value.startsWith("http://") && value !== "http://") return { http: value };
  const separator = value.indexOf(":");
  const kind = value.slice(0, separator);
  const rest = value.slice(separator + 1);
  if (separator > 0 && rest) {
    if (kind === "tcp" && tcpTarget(rest)) return { tcp: rest };
    if (kind === "log") return { log: rest };
    if (kind === "cmd") return { cmd: rest };
    if (kind === "file") return { file: rest };
  }
  throw new ParseError(
    `Unknown ready check '${value}'. Use tcp:<port>, http://<url>, log:<text>, cmd:<command>, or file:<path>`,
  );
}

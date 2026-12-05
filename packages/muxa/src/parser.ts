// Command line argument parser for muxa

/** The one check of a task's `ready`, as `dekit help config/tasks` lists them, less `sd_notify` */
export type ReadyCheck =
  | { tcp: string }
  | { http: string }
  | { log: string }
  | { cmd: string | string[] }
  | { file: string };

export type ParseMode = "basic" | "advanced";

/** Each verb acts on one process: `muxa <verb> <process>` */
const VERBS = ["logs", "restart", "stop", "start"] as const;

export interface VerbCall {
  verb: (typeof VERBS)[number];
  process: string;
  /** `logs` prints on as the process writes */
  follow?: boolean;
}

/** A first argument that muxa does not run as a command */
export const RESERVED_WORDS = ["workspaces", "ws", "check", "migrate", ...VERBS, "clean"] as const;

const HELP_FLAGS = ["--help", "-h"];
const VERSION_FLAGS = ["--version", "-V"];

/** The options of each subcommand that takes any */
const SUBCOMMAND_OPTIONS = { migrate: ["--dry-run", "-y", "--yes"], clean: ["-y", "--yes"] };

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

export interface ParseResult {
  /** Parsing mode - either basic (simple args) or advanced (using flags) */
  mode: ParseMode;
  /** Parsed commands to execute */
  commands: ParsedCommand[];
  /** Show help */
  help?: boolean;
  /** Show version */
  version?: boolean;
  /** Show workspaces */
  workspaces?: boolean;
  /** A verb and the process it acts on */
  verbCall?: VerbCall;
  /** Delete the log files of every directory where muxa ran */
  clean?: boolean;
  /** Migration command */
  migrate?: boolean;
  /** Dry run for migration */
  dryRun?: boolean;
  /** Skip confirmation prompts */
  yes?: boolean;
  /** When one process exits, muxa stops every process */
  killOthers?: boolean;
}

export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParseError";
  }
}

/**
 * Parse command line arguments according to muxa spec
 */
export function parseArguments(argv: string[]): ParseResult {
  const result: ParseResult = {
    mode: "basic",
    commands: [],
  };

  let i = 0;
  let inAdvancedMode = false;

  const helpOrVersion = argv.find((arg) => HELP_FLAGS.includes(arg) || VERSION_FLAGS.includes(arg));
  if (helpOrVersion && HELP_FLAGS.includes(helpOrVersion)) return { ...result, help: true };
  if (helpOrVersion) return { ...result, version: true };

  const reserved = RESERVED_WORDS.find((word) => word === argv[0]);
  if (reserved) return { ...result, ...parseReserved(reserved, argv.slice(1)) };

  while (i < argv.length) {
    const arg = argv[i];
    if (!arg) {
      i++;
      continue;
    }

    if (arg === "-k" || arg === "--kill-others") {
      result.killOthers = true;
      i++;
      continue;
    }

    if (arg === "--dep" || arg === "--ready") {
      const process = result.commands.at(-1);
      if (!inAdvancedMode && process) {
        throw new ParseError("Cannot mix basic and advanced arguments");
      }
      if (!process) throw new ParseError(`Option ${arg} must follow a process`);
      const value = valueAt(argv, i + 1);
      if (arg === "--dep") {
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

    if (arg === "-c" || arg === "--command") {
      if (!inAdvancedMode && result.commands.length > 0) {
        throw new ParseError("Cannot mix basic and advanced arguments");
      }
      inAdvancedMode = true;
      result.mode = "advanced";

      i++;
      const command = valueAt(argv, i);
      if (!command) {
        throw new ParseError("Option -c requires a command");
      }
      const cmd: PlainCommand = {
        command,
        type: "command",
      };

      const name = valueAt(argv, i + 1);
      if (name) {
        cmd.name = name;
        i++;
      }

      result.commands.push(cmd);
      i++;
      continue;
    }

    if (arg === "-s" || arg === "--script") {
      if (!inAdvancedMode && result.commands.length > 0) {
        throw new ParseError("Cannot mix basic and advanced arguments");
      }
      inAdvancedMode = true;
      result.mode = "advanced";

      i++;
      const target = valueAt(argv, i);
      if (!target) {
        throw new ParseError("Option -s requires a package identifier");
      }
      i++;
      const script = valueAt(argv, i);
      if (!script) {
        throw new ParseError("Option -s requires a script name after package identifier");
      }
      const cmd: ScriptCommand = {
        target,
        script,
        type: "script",
      };

      const name = valueAt(argv, i + 1);
      if (name) {
        cmd.name = name;
        i++;
      }

      result.commands.push(cmd);
      i++;
      continue;
    }

    if (arg === "-w" || arg === "--workspace") {
      if (!inAdvancedMode && result.commands.length > 0) {
        throw new ParseError("Cannot mix basic and advanced arguments");
      }
      inAdvancedMode = true;
      result.mode = "advanced";

      i++;
      const target = valueAt(argv, i);
      if (!target) {
        throw new ParseError("Option -w requires a package identifier");
      }
      i++;
      const command = valueAt(argv, i);
      if (!command) {
        throw new ParseError("Option -w requires a command after package identifier");
      }
      const cmd: PackageCommand = {
        command,
        target,
        type: "workspace",
      };

      const name = valueAt(argv, i + 1);
      if (name) {
        cmd.name = name;
        i++;
      }

      result.commands.push(cmd);
      i++;
      continue;
    }

    if (arg === "-d" || arg === "--docker-compose") {
      if (!inAdvancedMode && result.commands.length > 0) {
        throw new ParseError("Cannot mix basic and advanced arguments");
      }
      inAdvancedMode = true;
      result.mode = "advanced";

      const service = valueAt(argv, i + 1);
      if (!service) {
        throw new ParseError("Option -d requires a Compose service");
      }
      const cmd: ComposeCommand = { service, type: "compose" };
      const name = valueAt(argv, i + 2);
      if (name) cmd.name = name;
      result.commands.push(cmd);
      i += cmd.name ? 3 : 2;
      continue;
    }

    if (arg === "-i" || arg === "--image") {
      if (!inAdvancedMode && result.commands.length > 0) {
        throw new ParseError("Cannot mix basic and advanced arguments");
      }
      inAdvancedMode = true;
      result.mode = "advanced";

      i++;
      const env: string[] = [];
      for (let value = valueAt(argv, i); value?.includes("="); value = valueAt(argv, i)) {
        env.push(value);
        i++;
      }
      const image = valueAt(argv, i);
      if (!image) {
        throw new ParseError(
          env.length > 0
            ? "Option -i requires an image after the env values"
            : "Option -i requires an image",
        );
      }
      const cmd: ImageCommand = { image, env, type: "image" };
      const name = valueAt(argv, i + 1);
      if (name) cmd.name = name;
      result.commands.push(cmd);
      i += cmd.name ? 2 : 1;
      continue;
    }

    const owners = Object.entries(SUBCOMMAND_OPTIONS)
      .filter(([, options]) => options.includes(arg))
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

  return result;
}

function parseReserved(
  word: (typeof RESERVED_WORDS)[number],
  args: string[],
): Omit<ParseResult, "mode" | "commands"> {
  switch (word) {
    case "workspaces":
    case "ws":
      rejectExtra(args, []);
      return { workspaces: true };
    case "check":
      rejectExtra(args, []);
      return { migrate: true, dryRun: true };
    case "migrate":
      rejectExtra(args, SUBCOMMAND_OPTIONS.migrate);
      return {
        migrate: true,
        dryRun: args.includes("--dry-run") || undefined,
        yes: args.includes("--yes") || args.includes("-y") || undefined,
      };
    case "clean":
      rejectExtra(args, SUBCOMMAND_OPTIONS.clean);
      return { clean: true, yes: args.length > 0 || undefined };
    case "logs":
    case "restart":
    case "stop":
    case "start":
      return { verbCall: parseVerb(word, args) };
  }
}

/** A process's parts and its tab name cannot start with `-`, which is the next flag (ADR 0003) */
function valueAt(argv: string[], i: number): string | undefined {
  const arg = argv[i];
  return arg && !arg.startsWith("-") ? arg : undefined;
}

function rejectExtra(args: string[], options: string[]): void {
  const extra = args.find((arg) => !options.includes(arg));
  if (extra?.startsWith("-")) throw new ParseError(`Unknown option '${extra}'`);
  if (extra !== undefined) throw new ParseError(`Unexpected argument: ${extra}`);
}

function parseVerb(verb: VerbCall["verb"], args: string[]): VerbCall {
  const isFollow = (arg: string) => verb === "logs" && (arg === "-f" || arg === "--follow");
  const [target, extra] = args.filter((arg) => !isFollow(arg));
  if (!target) {
    throw new ParseError(
      `muxa ${verb} needs a process name. To run a program named ${verb}, use: muxa -c ${verb}`,
    );
  }
  if (target.startsWith("-")) throw new ParseError(`Unknown option '${target}'`);
  if (extra?.startsWith("-")) throw new ParseError(`Unknown option '${extra}'`);
  if (extra !== undefined) throw new ParseError(`Unexpected argument: ${extra}`);
  return { verb, process: target, follow: args.some(isFollow) || undefined };
}

/** A `--ready` value, in the forms of dekit's ready checks (`dekit help config/tasks`) */
function parseReadyCheck(value: string): ReadyCheck {
  if (value.startsWith("http://")) return { http: value };
  const separator = value.indexOf(":");
  const kind = value.slice(0, separator);
  const rest = value.slice(separator + 1);
  if (separator > 0 && rest) {
    if (kind === "tcp") return { tcp: rest };
    if (kind === "log") return { log: rest };
    if (kind === "cmd") return { cmd: rest };
    if (kind === "file") return { file: rest };
  }
  throw new ParseError(
    `Unknown ready check '${value}'. Use tcp:<port>, http://<url>, log:<text>, cmd:<command>, or file:<path>`,
  );
}

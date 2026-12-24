// Converts a package.json script that starts several processes at the same time to a muxa command

import { isReservedWord } from "../parser";
import { quotedWord } from "../shell";
import { escapeRegex } from "../utils";

export interface ConvertContext {
  /** The directories of the packages, relative to the root, that `cd X &&` can name */
  packagePaths: string[];
  /** The scripts of the package.json, in file order, that a pattern expands to */
  scripts: Record<string, string>;
  /** The project's run command (`yarn run`), for the scripts npm-run-all names */
  runCommand: string;
  /** The script being converted: a pattern that matches it would start muxa inside muxa */
  self?: string;
}

export interface PatternMatch {
  pattern: string;
  scripts: string[];
}

export type Conversion = { command: string; patterns: PatternMatch[] } | { skip: string };

interface Token {
  type: "word" | "op";
  value: string;
  start: number;
  end: number;
}

interface Process {
  command: string;
  name?: string;
  package?: string;
}

const TOOLS = new Set(["concurrently", "npm-run-all", "run-p", "run-s"]);
// `>&` before `>` and `&`, so `2>&1` is one redirect and starts nothing in the background
const OPERATORS = ["&&", "||", ">>", ">&", "&", "|", ";", ">", "<", "(", ")"];
const SHELL_SKIP = { skip: "it uses shell syntax that migrate does not convert" };
const SEQUENTIAL_SKIP = {
  skip: "it runs the scripts one after another, and muxa starts every process at the same time",
};
const decidesByExit = (option: string) => ({
  skip: `${option} decides by how a process exits, and muxa -k stops the other processes on any exit`,
});
const unknownOption = (tool: string, option: string) => ({
  skip: `migrate does not know the ${tool} option ${option}`,
});

/**
 * The muxa command for a script that starts several processes at the same time, the reason
 * migrate skips it, or undefined for a script that starts one process
 */
export function convertScript(script: string, ctx: ConvertContext): Conversion | undefined {
  const tokens = tokenize(script);
  if (!tokens) return undefined;
  const isCandidate = tokens.some(
    (t) => (t.type === "word" && TOOLS.has(t.value)) || (t.type === "op" && t.value === "&"),
  );
  if (!isCandidate) return undefined;

  const ops = tokens.filter((t) => t.type === "op");
  const isRunner = (t: Token | undefined) => t?.value === "npx" || t?.value === "bunx";
  const words = isRunner(tokens[0]) ? tokens.slice(1) : tokens;
  const prefix = envPrefix(script, words);
  const toolAt = prefix.length + (isRunner(words[prefix.length]) ? 1 : 0);
  // Neither a variable nor a runner is a tool or `&`, so a candidate has a word here
  const tool = (words[toolAt] as Token).value;
  if (ops.length === 0 && TOOLS.has(tool)) {
    const args = words.slice(toolAt + 1).map((t) => t.value);
    const conversion =
      tool === "concurrently" ? convertConcurrently(args, ctx) : convertNpmRunAll(tool, args, ctx);
    if (!("command" in conversion) || prefix.length === 0) return conversion;
    const [first, last] = [prefix[0] as Token, prefix.at(-1) as Token];
    return {
      ...conversion,
      command: `${script.slice(first.start, last.end)} ${conversion.command}`,
    };
  }
  if (ops.length === 0) {
    const behind = words.find((t) => TOOLS.has(t.value))?.value;
    return { skip: `migrate does not convert ${behind} behind ${tool}` };
  }
  if (ops.some((t) => t.value === "&")) return convertBackground(script, tokens, ctx);
  return SHELL_SKIP;
}

/**
 * The words in front of the tool that set variables for it, `cross-env A=1` or `A=1`: muxa
 * passes its variables to every process, so they stay in front of muxa
 */
function envPrefix(script: string, words: Token[]): Token[] {
  const behindCrossEnv = words[0]?.value === "cross-env";
  const start = behindCrossEnv ? 1 : 0;
  // The shell takes `A=1` as a variable only with the name unquoted; cross-env reads any word
  const isVariable = (t: Token) =>
    /^[A-Za-z_][A-Za-z0-9_]*=/.test(behindCrossEnv ? t.value : script.slice(t.start, t.end));
  return words.slice(0, start + words.slice(start).findIndex((t) => !isVariable(t)));
}

function convertConcurrently(args: string[], ctx: ConvertContext): Conversion {
  let namesText: string | undefined;
  let separator = ",";
  let killOthers = false;
  const commands: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (!arg.startsWith("-")) {
      commands.push(arg);
      continue;
    }
    const equals = arg.startsWith("--") ? arg.indexOf("=") : -1;
    const option = equals === -1 ? arg : arg.slice(0, equals);
    const value = () => (equals === -1 ? args[++i] : arg.slice(equals + 1));
    switch (option) {
      case "-n":
      case "--names":
        namesText = value();
        break;
      case "--name-separator":
        separator = value() ?? ",";
        break;
      // Output looks: muxa shows each process in its own tab
      case "-c":
      case "--prefix-colors":
      case "-p":
      case "--prefix":
      case "-l":
      case "--prefix-length":
      case "-t":
      case "--timestamp-format":
        value();
        break;
      case "-r":
      case "--raw":
      case "--no-color":
      case "-g":
      case "--group":
      case "--timings":
      case "-i":
      case "--handle-input":
      case "--pad-prefix":
        break;
      case "-k":
      case "--kill-others":
        killOthers = true;
        break;
      case "--kill-others-on-fail":
      case "-s":
      case "--success":
      case "--bail":
        return decidesByExit(option);
      case "--restart-tries":
      case "--restart-after":
        return { skip: `muxa has no option to restart a process that exits (${option})` };
      default:
        return unknownOption("concurrently", option);
    }
  }

  const names = namesText?.split(separator);
  const processes: Process[] = [];
  const patterns: PatternMatch[] = [];
  for (const [i, command] of commands.entries()) {
    const name = names?.[i] || undefined;
    const short = /^(npm|yarn|pnpm|bun):(.+)$/.exec(command);
    if (!short) {
      processes.push({ ...cdProcess(command, ctx), name });
      continue;
    }
    const [, manager, script = ""] = short;
    if (!script.includes("*")) {
      processes.push({ command: `${manager} run ${script}`, name });
      continue;
    }
    // concurrently names each process by the part the pattern matched
    const regex = new RegExp(`^${script.split("*").map(escapeRegex).join("(.*)")}$`);
    const matches = patternKeys(ctx).flatMap((key) => {
      const match = regex.exec(key);
      return match ? [{ key, name: match.slice(1).join("") }] : [];
    });
    if (matches.length === 0) return { skip: `${command} matches no script` };
    patterns.push({ pattern: command, scripts: matches.map((m) => m.key) });
    for (const match of matches) {
      processes.push({ command: `${manager} run ${match.key}`, name: match.name || undefined });
    }
  }
  return { command: muxaCommand(processes, killOthers), patterns };
}

function convertNpmRunAll(tool: string, args: string[], ctx: ConvertContext): Conversion {
  if (tool === "run-s") return SEQUENTIAL_SKIP;
  let parallel = tool === "run-p";
  const names: string[] = [];
  for (const arg of args) {
    if (!arg.startsWith("-")) {
      names.push(arg);
      continue;
    }
    switch (arg) {
      case "-p":
      case "--parallel":
        if (tool !== "npm-run-all") return unknownOption(tool, arg);
        // A second group, or scripts before the first, run one after another
        if (parallel || names.length > 0) return SEQUENTIAL_SKIP;
        parallel = true;
        break;
      case "-s":
      case "--sequential":
      case "--serial":
        return SEQUENTIAL_SKIP;
      // Output looks, and a failure that muxa never stops on
      case "-l":
      case "--print-label":
      case "-n":
      case "--print-name":
      case "--aggregate-output":
      case "--silent":
      case "-c":
      case "--continue-on-error":
        break;
      case "-r":
      case "--race":
      case "--bail":
        return decidesByExit(arg);
      default:
        return unknownOption(tool, arg);
    }
  }
  if (!parallel) return SEQUENTIAL_SKIP;
  // An argument with a space passes arguments to the script, as `"lint -- --fix"`
  if (names.some((name) => /\s/.test(name))) return SHELL_SKIP;

  const scripts: string[] = [];
  const patterns: PatternMatch[] = [];
  for (const name of names) {
    if (!name.includes("*")) {
      scripts.push(name);
      continue;
    }
    // npm-run-all's `*` stays within one part of a `:` name, and `**` crosses parts
    const source = name
      .split("**")
      .map((part) => part.split("*").map(escapeRegex).join("[^:]+"))
      .join(".+");
    const regex = new RegExp(`^${source}$`);
    const matches = patternKeys(ctx).filter((key) => regex.test(key));
    if (matches.length === 0) return { skip: `${name} matches no script` };
    patterns.push({ pattern: name, scripts: matches });
    scripts.push(...matches);
  }
  const processes = scripts.map((script) => ({
    command: `${ctx.runCommand} ${quotedWord(script)}`,
    name: script,
  }));
  return { command: muxaCommand(processes), patterns };
}

/** `a & b & wait` */
function convertBackground(script: string, tokens: Token[], ctx: ConvertContext): Conversion {
  const parts: Token[][] = [[]];
  for (const token of tokens) {
    if (token.type === "op" && token.value === "&") parts.push([]);
    else parts.at(-1)?.push(token);
  }
  const last = parts.pop();
  if (last?.length !== 1 || last[0]?.value !== "wait" || parts.length === 0) return SHELL_SKIP;

  const processes: Process[] = [];
  for (const part of parts) {
    const ops = part.filter((t) => t.type === "op");
    const isCd =
      ops.length === 1 && part[0]?.value === "cd" && part[2]?.value === "&&" && part.length > 3;
    if ((ops.length > 0 && !isCd) || part.length === 0) return SHELL_SKIP;
    processes.push(cdProcess(script.slice(part[0]?.start, part.at(-1)?.end), ctx));
  }
  return { command: muxaCommand(processes), patterns: [] };
}

/** `cd X && cmd` runs `cmd` in package X, as `-w X 'cmd'` */
function cdProcess(command: string, ctx: ConvertContext): Process {
  const tokens = tokenize(command);
  const [cd, dir, and, rest] = tokens ?? [];
  if (cd?.value !== "cd" || dir?.type !== "word" || and?.value !== "&&" || !rest) {
    return { command };
  }
  const pkg = dir.value.replace(/^\.\//, "").replace(/\/+$/, "");
  if (!ctx.packagePaths.includes(pkg)) return { command };
  return { command: command.slice(rest.start), package: pkg };
}

function patternKeys(ctx: ConvertContext): string[] {
  return Object.keys(ctx.scripts).filter((key) => key !== ctx.self);
}

function muxaCommand(processes: Process[], killOthers = false): string {
  const muxa = killOthers ? ["muxa", "-k"] : ["muxa"];
  // muxa reads a reserved first word as its own command: `muxa stop serve` stops serve
  const reservedFirst = isReservedWord(processes[0]?.command);
  if (!reservedFirst && !processes.some((p) => p.name || p.package)) {
    return [...muxa, ...processes.map((p) => quotedWord(p.command))].join(" ");
  }
  const parts = processes.map((p) => {
    const flag = p.package ? `-w ${quotedWord(p.package)}` : "-c";
    return [flag, quotedWord(p.command), ...(p.name ? [quotedWord(p.name)] : [])].join(" ");
  });
  return [...muxa, ...parts].join(" ");
}

/** Puts `program`, a shell command, in the place of the word `muxa` in a command that convertScript wrote */
export function withMuxaAs(program: string, command: string): string {
  const { start, end } = (tokenize(command) as Token[]).find((t) => t.value === "muxa") as Token;
  return command.slice(0, start) + program + command.slice(end);
}

/** Shell words and operators, or undefined for an open quote or a substitution */
function tokenize(text: string): Token[] | undefined {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text.charAt(i))) {
      i++;
      continue;
    }
    const op = OPERATORS.find((o) => text.startsWith(o, i));
    if (op) {
      tokens.push({ type: "op", value: op, start: i, end: i + op.length });
      i += op.length;
      continue;
    }
    const start = i;
    let value = "";
    while (i < text.length && !/\s/.test(text.charAt(i))) {
      const char = text.charAt(i);
      if (OPERATORS.some((o) => text.startsWith(o, i))) break;
      if (char === "`" || text.startsWith("$(", i)) return undefined;
      if (char === "'") {
        const close = text.indexOf("'", i + 1);
        if (close === -1) return undefined;
        value += text.slice(i + 1, close);
        i = close + 1;
      } else if (char === '"') {
        i++;
        while (i < text.length && text[i] !== '"') {
          if (text[i] === "\\" && /["\\$`]/.test(text.charAt(i + 1))) i++;
          value += text[i];
          i++;
        }
        if (i >= text.length) return undefined;
        i++;
      } else if (char === "\\") {
        value += text.charAt(i + 1);
        i += 2;
      } else {
        value += char;
        i++;
      }
    }
    tokens.push({ type: "word", value, start, end: i });
  }
  return tokens;
}

/** A task's `cmd` in dekit.yaml: a string dekit splits into words, or the words themselves */
export type DekitCommand = string | string[];

/**
 * The `cmd` dekit runs for a command as typed. dekit runs no shell, and a shell's syntax in a
 * string is an error, so such a command runs through `sh -c`.
 */
export function dekitCommand(command: string): DekitCommand {
  return needsShellWrapping(command) ? ["sh", "-c", command] : command;
}

/** The command as typed, from the `cmd` of dekit.yaml or of `dekit ls` */
export function typedCommand(cmd: DekitCommand | undefined): string {
  if (typeof cmd === "string") return cmd;
  return shellWrapped(cmd ?? []) ?? (cmd ?? []).join(" ");
}

/** The command that `words` run through `sh -c`, or undefined when they run no shell */
export function shellWrapped(words: string[]): string | undefined {
  return words.length === 3 && words[0] === "sh" && words[1] === "-c" ? words[2] : undefined;
}

/** Whether dekit runs the same words for both: `dekit ls` gives a string `cmd` as its words */
export function sameDekitCommand(
  current: DekitCommand | undefined,
  next: DekitCommand | undefined,
): boolean {
  return JSON.stringify(shellWords(current ?? [])) === JSON.stringify(shellWords(next ?? []));
}

/**
 * The tab name a command had when muxa ran `dekit mprocs` with `--names` (ADR 0002), which names
 * its log file
 */
export function mprocsModeTabName(command: string): string {
  return needsShellWrapping(command) ? `sh -c '${escapeShellCommand(command)}'` : command;
}

/**
 * Whether a command runs through `sh -c`: dekit runs a string `cmd` without a shell
 */
export function needsShellWrapping(command: string): boolean {
  if (/[&|<>;]/.test(command)) return true;

  if (/[*?[\]]/.test(command)) return true;

  if (/\{[^}]+\}/.test(command)) return true;

  if (/\$/.test(command)) return true;

  if (/`[^`]+`/.test(command)) return true;

  if (/\([^)]+\)/.test(command)) return true;

  if (/(?:^|[\s:])~/.test(command)) return true;

  if (/\\/.test(command)) return true;

  if (/["']/.test(command)) return true;

  if (/\d*>[>&]?\d*/.test(command)) return true;

  if (/<<-?\s*\w+/.test(command)) return true;

  // dekit refuses these in a string command: a variable set before the command, a comment, a line break, and a shell keyword
  if (/^\s*[A-Za-z_]\w*=/.test(command)) return true;
  if (/(?:^|\s)#/.test(command)) return true;
  if (/[\n\r]/.test(command)) return true;
  if (
    /^\s*(?:!|if|then|else|elif|fi|case|esac|for|select|while|until|do|done|function|time|\{|\}|\[\[|\]\])(?:\s|$)/.test(
      command,
    )
  )
    return true;

  // A shell builtin is no program dekit can start
  if (
    /^\s*(?:\.|alias|break|cd|command|continue|eval|exec|exit|export|readonly|return|set|shift|source|trap|ulimit|umask|unalias|unset|wait)(?:\s|$)/.test(
      command,
    )
  )
    return true;

  return false;
}

/**
 * The words dekit runs for a string `cmd`: it splits on blanks as a shell does, with quotes and
 * backslashes, but expands nothing
 */
export function shellWords(cmd: DekitCommand): string[] {
  if (typeof cmd !== "string") return cmd;
  const words: string[] = [];
  let word: string | undefined;
  let quote: "'" | '"' | undefined;
  for (let i = 0; i < cmd.length; i++) {
    const char = cmd[i] as string;
    if (quote === "'") {
      if (char === "'") quote = undefined;
      else word += char;
    } else if (char === "\\" && i + 1 < cmd.length) {
      const escaped = cmd[++i] as string;
      // In double quotes a backslash escapes only these, as in a shell
      word = (word ?? "") + (quote && !'"\\$`'.includes(escaped) ? `\\${escaped}` : escaped);
    } else if (quote === '"') {
      if (char === '"') quote = undefined;
      else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      word ??= "";
    } else if (/\s/.test(char)) {
      if (word !== undefined) words.push(word);
      word = undefined;
    } else {
      word = (word ?? "") + char;
    }
  }
  if (word !== undefined) words.push(word);
  return words;
}

/** `word` as a shell reads it back: as it is when it holds no character a shell treats apart */
export function quotedWord(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${escapeShellCommand(word)}'`;
}

/**
 * The command with each `'` escaped, for a place inside single quotes
 */
export function escapeShellCommand(cmd: string): string {
  return cmd.replace(/'/g, "'\\''");
}

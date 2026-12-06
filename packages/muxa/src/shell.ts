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
  if (cmd?.length === 3 && cmd[0] === "sh" && cmd[1] === "-c") return cmd[2] ?? "";
  return (cmd ?? []).join(" ");
}

/** Whether dekit runs the same words for both: `dekit ls` gives a string `cmd` as its words */
export function sameDekitCommand(
  current: DekitCommand | undefined,
  next: DekitCommand | undefined,
): boolean {
  return JSON.stringify(dekitWords(current)) === JSON.stringify(dekitWords(next));
}

/**
 * The tab name that muxa versions which passed dekit its commands with `--names` gave a command,
 * which names its log file
 */
export function oldWrappedTabName(command: string): string {
  return needsShellWrapping(command) ? `sh -c '${escapeShellCommand(command)}'` : command;
}

// A plain split, since dekitCommand gives a string only for words with no quote, backslash, or `$`
function dekitWords(cmd: DekitCommand | undefined): string[] {
  return typeof cmd === "string" ? cmd.split(/\s+/).filter(Boolean) : (cmd ?? []);
}

/**
 * Whether a command runs through `sh -c`: dekit runs a string `cmd` without a shell
 */
export function needsShellWrapping(command: string): boolean {
  if (/[&|<>;]/.test(command)) return true;

  if (/[*?[\]]/.test(command)) return true;

  if (/\{[^}]+\}/.test(command)) return true;

  if (/\$[\w{]/.test(command)) return true;

  if (/`[^`]+`/.test(command)) return true;
  if (/\$\([^)]+\)/.test(command)) return true;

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
 * The command with each `'` escaped, for a place inside single quotes
 */
export function escapeShellCommand(cmd: string): string {
  return cmd.replace(/'/g, "'\\''");
}

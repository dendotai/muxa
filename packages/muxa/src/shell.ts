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

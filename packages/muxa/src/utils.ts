import * as os from "node:os";
import * as path from "node:path";

/** A yes/no question with its default answer, as `confirm` from `@den-ai/yeah-no` asks it */
export type Ask = (question: string, options: { default: boolean }) => Promise<boolean>;

/** Where a command prints its lines: `log` to stdout, `error` to stderr */
export interface Output {
  log(message: string): void;
  error(message: string): void;
}

/**
 * Debug log if MUXA_DEBUG is set
 */
export function debugLog(message: string): void {
  if (process.env.MUXA_DEBUG) {
    console.error(`[muxa debug] ${message}`);
  }
}

/**
 * Format error message with helpful context
 */
/** A program's exit code as a shell reports it: 128 plus the signal's number when a signal stopped it */
export function shellExitCode(code: number | null, signal: number | null): number {
  return signal ? 128 + signal : (code ?? 0);
}

export function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export function listText(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The directory of an XDG variable; the XDG spec has programs ignore a relative one */
export function xdgHome(value: string | undefined, defaultInHome: string): string {
  return value && path.isAbsolute(value) ? value : path.join(os.homedir(), defaultInHome);
}

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function formatSize(bytes: number): string {
  const units = ["KB", "MB", "GB", "TB"];
  if (bytes < 1024) return `${bytes} B`;
  let size = bytes / 1024;
  let unit = 0;
  // Compare the printed value, so 1048575 bytes print as 1.0 MB, not 1024.0 KB
  let printed = size.toFixed(1);
  while (Number(printed) >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
    printed = size.toFixed(1);
  }
  return `${printed} ${units[unit]}`;
}

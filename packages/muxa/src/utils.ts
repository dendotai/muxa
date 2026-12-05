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
 * Check for duplicate tab names and prompt if found
 */
export async function checkDuplicateNames(
  names: string[],
  ask: Ask,
  output: Output,
): Promise<boolean> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const name of names) {
    if (seen.has(name)) {
      duplicates.add(name);
    }
    seen.add(name);
  }

  if (duplicates.size > 0) {
    const dupList = Array.from(duplicates).join(", ");
    output.error(
      `Warning: Duplicate tab name${duplicates.size > 1 ? "s" : ""} detected: ${dupList}`,
    );
    return await ask("Continue with duplicate names?", { default: false });
  }

  return true;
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
 * Check if muxa is already running (nested execution)
 */
export function checkNestedExecution(): void {
  if (process.env.MUXA_RUNNING) {
    throw new Error(
      "Nested muxa execution detected. " +
        "muxa is already running in a parent process. " +
        "This usually happens when a script tries to run muxa.",
    );
  }
}

/**
 * Format error message with helpful context
 */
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
  const units = ["KB", "MB", "GB"];
  if (bytes < 1024) return `${bytes} B`;
  let size = bytes / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size.toFixed(1)} ${units[unit]}`;
}

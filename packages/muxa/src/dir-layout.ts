import * as fs from "node:fs";
import * as path from "node:path";
import { DENO_CONFIG_FILES } from "./deno-config";
import { xdgHome } from "./utils";

const PROJECT_LOG_DIR = ".muxa/logs";

/**
 * A file or directory name can have 255 bytes, and dekit writes no log file, and reports no error, when
 * the name is longer. The rest is room for the suffixes of a duplicate name and of a log file.
 */
export const MAX_FILE_NAME_LENGTH = 200;

/** Where muxa keeps the log files and the runners of the processes started in `cwd` */
export interface DirLayout {
  cwd: string;
  /** Whether a project owns `cwd`; otherwise its logs, runners and Settings are in the user's directories */
  project: boolean;
  logDir: string;
  /** The Log directory for messages and `muxad.json`: `.muxa/logs` for a project, else `logDir` */
  shortLogDir: string;
  /** The directory that holds a root for each title of the processes */
  runnersDir: string;
}

/**
 * A project keeps its Log directory and runners in `.muxa/`. No project owns any other directory, so its
 * logs and runners go to the user's state directory.
 */
export function dirLayout(cwd: string): DirLayout {
  if (isProjectDir(cwd)) {
    return {
      cwd,
      project: true,
      logDir: path.resolve(cwd, PROJECT_LOG_DIR),
      shortLogDir: PROJECT_LOG_DIR,
      runnersDir: path.resolve(cwd, ".muxa"),
    };
  }
  const logDir = path.join(muxaStateDir(), "logs", homeDirName(cwd));
  return {
    cwd,
    project: false,
    logDir,
    shortLogDir: logDir,
    runnersDir: path.join(muxaStateDir(), "runners", homeDirName(cwd)),
  };
}

/** The full path of a Log directory in the short form of `DirLayout.shortLogDir` */
export function absoluteLogDir(cwd: string, shortLogDir: string): string {
  return path.resolve(cwd, shortLogDir);
}

/** The directories that share one `maxSizeTotal` with the full path `logDir`, itself included */
export function logDirsInTotal(logDir: string): string[] {
  if (!isHomeLogDir(logDir)) return [logDir];
  const homeLogDir = path.dirname(logDir);
  return fs
    .readdirSync(homeLogDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(homeLogDir, entry.name));
}

/**
 * The runners directory of a Log directory from the log directory list (ADR 0010). From the listed path, so
 * a clean with another XDG_STATE_HOME than the start finds them.
 */
export function runnersDirOf(logDir: string): string {
  // `.muxa/logs` sits beside the roots, and `<state>/muxa/logs/<directory>` has them in `<state>/muxa/runners/<directory>`
  if (isHomeLogDir(logDir)) {
    return path.join(path.dirname(path.dirname(logDir)), "runners", path.basename(logDir));
  }
  return path.dirname(logDir);
}

function isHomeLogDir(logDir: string): boolean {
  return path.basename(path.dirname(logDir)) === "logs";
}

/** Whether a project owns the directory; otherwise its logs and its Settings are in the user's directories */
export function isProjectDir(dir: string): boolean {
  return ["package.json", ...DENO_CONFIG_FILES].some((file) => fs.existsSync(path.join(dir, file)));
}

/** The directory of what muxa keeps for the user between runs */
export function muxaStateDir(): string {
  return path.join(xdgHome(process.env.XDG_STATE_HOME, ".local/state"), "muxa");
}

export function ensureMuxaDir(cwd: string): void {
  fs.mkdirSync(path.join(cwd, ".muxa"), { recursive: true });
  const gitignore = path.join(cwd, ".muxa", ".gitignore");
  if (!fs.existsSync(gitignore)) fs.writeFileSync(gitignore, "*\n");
}

/** The name of the directory that holds what muxa keeps in the user's home for `cwd` */
function homeDirName(cwd: string): string {
  // A doubled `_` keeps `/a_b` apart from `/a/b`; dekit fills in `{name}` and the like in a log path
  const dir = cwd.replaceAll("_", "__").replace(/[/\\:{}]/g, "_");
  return lastBytes(dir.replace(/^_/, "") || "_");
}

function lastBytes(name: string): string {
  const bytes = Buffer.from(name).subarray(-MAX_FILE_NAME_LENGTH);
  // The cut can fall inside a character, which then decodes as U+FFFD
  return bytes.toString().replace(/^�+/, "");
}

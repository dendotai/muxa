import { createHash } from "node:crypto";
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

/** Two files with one key are one file: the file system of macOS takes `Web.log` and `web.log` for one */
export function fileKey(file: string): string {
  return process.platform === "darwin" ? file.toLowerCase() : file;
}

/** Where muxa keeps the log files and the runners of the processes started in `cwd` */
export interface DirLayout {
  cwd: string;
  /** Whether a project owns `cwd`; otherwise its logs, runners and Settings are in the user's directories */
  project: boolean;
  logDir: string;
  /** The Log directory for messages: `.muxa/logs` for a project, else `logDir` */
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
      runnersDir: path.resolve(cwd, ".muxa", "runners"),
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
  // `.muxa/logs` has them in `.muxa/runners`, and `<state>/muxa/logs/<directory>` in `<state>/muxa/runners/<directory>`
  if (isHomeLogDir(logDir)) {
    return path.join(path.dirname(path.dirname(logDir)), "runners", path.basename(logDir));
  }
  return path.join(path.dirname(logDir), "runners");
}

function isHomeLogDir(logDir: string): boolean {
  return path.basename(path.dirname(logDir)) === "logs";
}

function isProjectDir(dir: string): boolean {
  return ["package.json", ...DENO_CONFIG_FILES].some((file) => fs.existsSync(path.join(dir, file)));
}

/** The directory of what muxa keeps for the user between runs */
function muxaStateDir(): string {
  return path.join(xdgHome(process.env.XDG_STATE_HOME, ".local/state"), "muxa");
}

/** Make `.muxa/` with its `.gitignore` before a write into it; a directory with no project gets none */
export function ensureMuxaDir(layout: DirLayout): void {
  if (!layout.project) return;
  const dir = path.join(layout.cwd, ".muxa");
  fs.mkdirSync(dir, { recursive: true });
  const gitignore = path.join(dir, ".gitignore");
  if (!fs.existsSync(gitignore)) fs.writeFileSync(gitignore, "*\n");
}

function logDirListFile(): string {
  return path.join(muxaStateDir(), "log-directories");
}

/** The full paths of the Log directories where muxa ran, which `muxa clean` reads */
export function readLogDirList(): string[] {
  let text: string;
  try {
    text = fs.readFileSync(logDirListFile(), "utf8");
  } catch {
    return [];
  }
  // Two starts at once can both add their directory
  return [...new Set(text.split("\n").filter((line) => line !== ""))];
}

export function recordLogDir(layout: DirLayout): void {
  if (readLogDirList().includes(layout.logDir)) return;
  fs.mkdirSync(path.dirname(logDirListFile()), { recursive: true });
  fs.appendFileSync(logDirListFile(), `${layout.logDir}\n`);
}

export function dropFromLogDirList(gone: string[]): void {
  const file = logDirListFile();
  // Read again just before the rename, so a directory that a start added meanwhile stays
  const kept = readLogDirList().filter((dir) => !gone.includes(dir));
  try {
    // Renamed, because a start that reads half a file adds its directory a second time
    fs.writeFileSync(`${file}.tmp`, kept.map((dir) => `${dir}\n`).join(""));
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // The next clean drops them
  }
}

/** The name of the directory that holds what muxa keeps in the user's home for `cwd` */
function homeDirName(cwd: string): string {
  // dekit fills in `{name}` and the like in a log path
  const dir = cwd.replace(/[/\\:{}]/g, "_").replace(/^_/, "") || "_";
  // The hash keeps apart two directories that give one name above, or whose names end in the same bytes
  const hash = createHash("sha256").update(cwd).digest("hex").slice(0, 8);
  return `${lastBytes(dir, MAX_FILE_NAME_LENGTH - hash.length - 1)}-${hash}`;
}

function lastBytes(name: string, length: number): string {
  const bytes = Buffer.from(name).subarray(-length);
  // The cut can fall inside a character, which then decodes as U+FFFD
  return bytes.toString().replace(/^�+/, "");
}

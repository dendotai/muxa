import * as fs from "node:fs";
import * as path from "node:path";
import { type DirLayout, ensureMuxaDir } from "../dir-layout";
import type { Ask } from "../utils";

const LOGS_LINE = "For a process's output under muxa, run `muxa logs <process>`.";

const DECLINED_FILE = path.join(".muxa", "claude-md-line-declined");

/**
 * Ask once whether to add a line about `muxa logs` to the CLAUDE.md of a project. A no is stored in
 * `.muxa/`, which only a project directory has.
 */
export async function offerLogsLine(layout: DirLayout, ask: Ask): Promise<void> {
  const { cwd } = layout;
  if (!layout.project || fs.existsSync(path.join(cwd, DECLINED_FILE))) return;
  const file = path.join(cwd, "CLAUDE.md");
  const text = readIfExists(file);
  if (
    text.includes("muxa logs") ||
    readIfExists(path.join(cwd, "AGENTS.md")).includes("muxa logs")
  ) {
    return;
  }

  if (await ask("Add a line about `muxa logs` to CLAUDE.md?", { default: false })) {
    // Appended, so the rest of the user's file stays byte for byte
    const gap = text === "" || text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
    fs.appendFileSync(file, `${gap}${LOGS_LINE}\n`);
  } else {
    ensureMuxaDir(layout);
    fs.writeFileSync(path.join(cwd, DECLINED_FILE), "");
  }
}

/** The file's text, or "" when it is missing; any other error throws, so an unreadable file is never written over */
function readIfExists(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

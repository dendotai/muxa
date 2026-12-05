// Reads a directory's deno.json or deno.jsonc, which both allow comments and trailing commas

import * as fs from "node:fs";
import * as path from "node:path";
import {
  findNodeAtLocation,
  type ParseError,
  parse,
  parseTree,
} from "jsonc-parser/lib/esm/main.js";

export const DENO_CONFIG_FILES = ["deno.json", "deno.jsonc"];

export interface DenoConfig {
  /** Full path of the file */
  file: string;
  name?: unknown;
  workspace?: unknown;
  tasks?: unknown;
  muxa?: unknown;
  /** 1-based line of the `tasks` key */
  tasksLine?: number;
}

/** The first of deno.json and deno.jsonc in `dir` */
function denoConfigPath(dir: string): string | null {
  for (const name of DENO_CONFIG_FILES) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

/** The deno.json or deno.jsonc in `dir`, or null when it is missing or not an object */
export function readDenoConfig(dir: string): DenoConfig | null {
  const file = denoConfigPath(dir);
  if (!file) return null;

  let content: string;
  try {
    content = fs.readFileSync(file, "utf-8");
  } catch {
    return null;
  }
  const errors: ParseError[] = [];
  const options = { allowTrailingComma: true };
  const value: unknown = parse(content, errors, options);
  if (errors.length > 0 || typeof value !== "object" || value === null || Array.isArray(value)) {
    if (process.env.MUXA_DEBUG) console.error(`[deno] Failed to read ${file}`);
    return null;
  }

  const tree = parseTree(content, [], options);
  // The value's parent is the property node, which starts at the key
  const keyOffset = tree && findNodeAtLocation(tree, ["tasks"])?.parent?.offset;
  const tasksLine =
    keyOffset === undefined ? undefined : content.slice(0, keyOffset).split("\n").length;

  return { ...(value as Omit<DenoConfig, "file" | "tasksLine">), file, tasksLine };
}

/** The patterns of the `workspace` field: an array, or an object with `members` */
export function denoWorkspacePatterns(config: DenoConfig | null): string[] {
  const workspace = config?.workspace;
  const members =
    typeof workspace === "object" && workspace !== null && !Array.isArray(workspace)
      ? (workspace as { members?: unknown }).members
      : workspace;
  return Array.isArray(members) ? members.filter((m): m is string => typeof m === "string") : [];
}

/** The task names of a deno.json `tasks` field */
export function denoTaskNames(config: DenoConfig | null): string[] {
  const tasks = config?.tasks;
  return typeof tasks === "object" && tasks !== null ? Object.keys(tasks) : [];
}

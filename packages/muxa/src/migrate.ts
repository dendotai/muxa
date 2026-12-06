import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { CommandContext } from "./command-context";
import { type Conversion, convertScript, shellWords } from "./migrate-scripts";
import { escapeRegex, listText } from "./utils";
import { discoverWorkspaces, type PackageManager, runCommand } from "./workspace";

const MUXA_PACKAGE = "@den-ai/muxa";

interface Candidate {
  name: string;
  script: string;
  conversion: Conversion;
}

/** What every replace in one migrate reads, and the steps that run before the first replace only */
interface MigrateRun {
  context: CommandContext;
  manager: PackageManager;
  yes: boolean;
  backupChecked: boolean;
  dependencyChecked: boolean;
}

/** List the scripts that start several processes, replace them with muxa, and return muxa's exit code */
export async function runMigrate(
  context: CommandContext,
  { dryRun, yes }: { dryRun: boolean; yes: boolean },
): Promise<number> {
  const { cwd, ask, output } = context;
  if (!fs.existsSync(path.join(cwd, "package.json")))
    throw new Error(`muxa migrate found no package.json in ${cwd}`);
  const scripts: Record<string, string> =
    JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8")).scripts ?? {};

  const workspace = discoverWorkspaces(cwd);
  // The script runs on other machines, so it takes the named manager even when it is not in PATH
  const manager = workspace.namedManager ?? "npm";
  const packagePaths = [...workspace.packages.values()]
    .map((info) => info.path)
    .filter((p) => p !== ".");
  const ctx = { packagePaths, scripts, runCommand: runCommand(manager) };
  const candidates = Object.entries(scripts).flatMap(([name, script]): Candidate[] => {
    const conversion =
      typeof script === "string" ? convertScript(script, { ...ctx, self: name }) : undefined;
    return conversion ? [{ name, script, conversion }] : [];
  });
  if (candidates.length === 0) {
    output.log("No script in package.json starts several processes at the same time.");
    return 0;
  }

  const asks = !dryRun && !yes;
  if (asks && !context.interactive) {
    candidates.forEach((candidate, i) => {
      printCandidate(context, candidate, i);
    });
    throw new Error(
      "muxa migrate cannot ask before it replaces a script, because its input is not a terminal. To replace every script with no question, run: muxa migrate --yes",
    );
  }

  const run: MigrateRun = { context, manager, yes, backupChecked: false, dependencyChecked: false };
  for (const [i, candidate] of candidates.entries()) {
    printCandidate(context, candidate, i);
    const { conversion, name } = candidate;
    if (dryRun || "skip" in conversion) continue;
    if (asks) {
      if (await ask("Try it now?", { default: true })) tryCommand(cwd, conversion.command);
      if (!(await ask(`Replace "${name}" in package.json?`, { default: false }))) continue;
    }
    await replaceScript(run, candidate, conversion.command);
  }
  return 0;
}

function printCandidate(
  { cwd, output }: CommandContext,
  { name, script, conversion }: Candidate,
  i: number,
): void {
  // A blank line before each script after the first, so the answers stay under their script
  if (i > 0) output.log("");
  output.log(`${JSON.stringify(name)}: ${JSON.stringify(script)}`);
  if ("skip" in conversion) {
    output.log(`     Skipped: ${conversion.skip}.`);
  } else {
    output.log(`     → ${JSON.stringify(conversion.command)}`);
    for (const { pattern, scripts } of conversion.patterns) {
      output.log(
        `     ${pattern} matches ${listText(scripts)} now. A matching script added later does not start.`,
      );
    }
    for (const file of filesRunningWithNoTerminal(cwd, name)) {
      output.log(
        `     Warning: ${file} runs ${JSON.stringify(name)} with no terminal, where muxa exits with "Stdin is not a tty".`,
      );
    }
  }
}

/** The CI workflows and git hooks that run the script, since muxa exits 1 with no terminal */
function filesRunningWithNoTerminal(cwd: string, name: string): string[] {
  const hooksPath = spawnSync("git", ["config", "--get", "core.hooksPath"], {
    cwd,
    encoding: "utf8",
  }).stdout?.trim();
  const dirs = [".github/workflows", ".githooks", ".husky", ...(hooksPath ? [hooksPath] : [])];
  const runs = new RegExp(`\\brun(?:-script)?\\s+${escapeRegex(name)}(?![\\w:-])`);
  const files = new Set<string>();
  for (const relative of dirs) {
    const dir = path.resolve(cwd, relative);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const file = path.join(dir, entry.name);
      if (runs.test(fs.readFileSync(file, "utf8"))) files.add(path.relative(cwd, file));
    }
  }
  return [...files];
}

function tryCommand(cwd: string, command: string): void {
  const args = shellWords(command)?.slice(1) ?? [];
  // The muxa that runs now, since the project may not have muxa installed yet
  spawnSync(process.execPath, [path.resolve(process.argv[1] ?? ""), ...args], {
    cwd,
    stdio: "inherit",
  });
}

async function replaceScript(
  run: MigrateRun,
  { name, script }: Candidate,
  command: string,
): Promise<void> {
  const { cwd, output } = run.context;
  const file = path.join(cwd, "package.json");
  if (!run.backupChecked) {
    run.backupChecked = true;
    await backUpPackageJson(run.context, run.yes);
  }

  const text = fs.readFileSync(file, "utf8");
  const scriptsAt = Math.max(text.indexOf('"scripts"'), 0);
  // In place, so the rest of the file keeps its formatting
  const entry = new RegExp(
    `(${escapeRegex(JSON.stringify(name))}\\s*:\\s*)${escapeRegex(JSON.stringify(script))}`,
  );
  const rest = text.slice(scriptsAt);
  let updated: string;
  if (entry.test(rest)) {
    updated =
      text.slice(0, scriptsAt) +
      rest.replace(entry, (_, key: string) => `${key}${JSON.stringify(command)}`);
  } else {
    const pkg = JSON.parse(text);
    pkg.scripts[name] = command;
    const indent = /\n([ \t]+)"/.exec(text)?.[1] ?? "  ";
    updated = `${JSON.stringify(pkg, null, indent)}\n`;
  }
  fs.writeFileSync(file, updated);
  output.log(`Replaced ${JSON.stringify(name)} in package.json.`);

  if (!run.dependencyChecked) {
    run.dependencyChecked = true;
    await addMuxaDependency(run.context, run.manager, run.yes);
  }
}

async function backUpPackageJson(
  { cwd, ask, output }: CommandContext,
  yes: boolean,
): Promise<void> {
  const tracked =
    spawnSync("git", ["ls-files", "--error-unmatch", "package.json"], { cwd }).status === 0;
  const changed =
    tracked &&
    (spawnSync("git", ["status", "--porcelain", "package.json"], { cwd, encoding: "utf8" })
      .stdout ?? "") !== "";
  if (tracked && !changed) return;

  const reason = tracked
    ? "package.json has uncommitted changes, so git cannot restore it."
    : "git does not track package.json, so git cannot restore it.";
  output.log(reason);
  if (!yes && !(await ask("Save a copy to package.json.bak first?", { default: true }))) return;
  fs.copyFileSync(path.join(cwd, "package.json"), path.join(cwd, "package.json.bak"));
  output.log("Saved a copy to package.json.bak.");
}

async function addMuxaDependency(
  { cwd, ask, output, testMode }: CommandContext,
  manager: PackageManager,
  yes: boolean,
): Promise<void> {
  const pkg = JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8"));
  if (pkg.dependencies?.[MUXA_PACKAGE] || pkg.devDependencies?.[MUXA_PACKAGE]) return;

  const [program = manager, ...args] = addCommand(cwd, manager, pkg.workspaces !== undefined);
  const shown = [program, ...args].join(" ");
  if (
    !yes &&
    !(await ask(`Add ${MUXA_PACKAGE} to devDependencies with ${shown}?`, { default: true }))
  ) {
    output.log(`The new script needs muxa. To add it later, run: ${shown}`);
    return;
  }
  if (testMode) {
    output.log(`Would execute: ${shown}`);
    return;
  }
  const result = spawnSync(program, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) {
    output.error(
      `Warning: ${shown} failed, so the new script fails with "muxa: command not found" until muxa is added.`,
    );
  }
}

function addCommand(cwd: string, manager: PackageManager, hasWorkspaces: boolean): string[] {
  switch (manager) {
    case "npm":
      return ["npm", "install", "--save-dev", MUXA_PACKAGE];
    case "yarn": {
      // Yarn 1 refuses to add to a workspace root without -W
      const version = spawnSync("yarn", ["--version"], { cwd, encoding: "utf8" }).stdout ?? "";
      const root = hasWorkspaces && version.startsWith("1.") ? ["-W"] : [];
      return ["yarn", "add", "--dev", ...root, MUXA_PACKAGE];
    }
    case "pnpm": {
      // pnpm refuses to add to a workspace root without -w
      const root = fs.existsSync(path.join(cwd, "pnpm-workspace.yaml")) ? ["-w"] : [];
      return ["pnpm", "add", "--save-dev", ...root, MUXA_PACKAGE];
    }
    case "bun":
      return ["bun", "add", "--dev", MUXA_PACKAGE];
    case "deno":
      return ["deno", "add", "--dev", `npm:${MUXA_PACKAGE}`];
  }
}

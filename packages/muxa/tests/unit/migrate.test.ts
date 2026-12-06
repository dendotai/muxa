import * as fs from "node:fs";
import * as path from "node:path";
import { discoverWithPath } from "@tests/helpers/fake-package-manager";
import { cleanupFixture, createTempWorkspace } from "@tests/helpers/fixture-helpers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runMigrate } from "@/migrate";

let dir: string;
afterEach(() => {
  vi.restoreAllMocks();
  cleanupFixture(dir);
});

function project(files: Record<string, string>): string {
  dir = createTempWorkspace("muxa-migrate-unit");
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

/** What `muxa migrate --dry-run` prints for `cwd`, with `PATH` as given */
async function dryRun(cwd: string, PATH = process.env.PATH ?? ""): Promise<string> {
  const lines: string[] = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => lines.push(line));
  const previous = process.env.PATH;
  process.env.PATH = PATH;
  try {
    await runMigrate(cwd, { dryRun: true, yes: false });
  } finally {
    process.env.PATH = previous;
  }
  return lines.join("\n");
}

const json = (value: unknown) => JSON.stringify(value, null, 2);

describe("runMigrate", () => {
  it("reads the Packages of the directory it was given, not the current directory", async () => {
    project({
      "package.json": json({
        name: "shop",
        workspaces: ["packages/*"],
        scripts: { dev: "cd packages/web && vite & cd packages/api && node . & wait" },
      }),
      "packages/web/package.json": json({ name: "web" }),
    });
    expect(process.cwd()).not.toBe(dir);

    expect(await dryRun(dir)).toContain(
      `→ "muxa -w packages/web vite -c 'cd packages/api && node .'"`,
    );
  });

  it("writes the run command of the lockfile's manager, even when it is not in PATH", async () => {
    project({
      "package.json": json({
        name: "shop",
        scripts: { dev: "run-p web api", web: "vite", api: "node ." },
      }),
      "yarn.lock": "",
    });
    expect(discoverWithPath(dir, "/nonexistent").namedManager).toBe("yarn");

    expect(await dryRun(dir, "/nonexistent")).toContain(
      `muxa -c 'yarn run web' web -c 'yarn run api' api`,
    );
  });

  it("writes npm run when nothing names a manager", async () => {
    project({
      "package.json": json({
        name: "shop",
        scripts: { dev: "run-p web api", web: "vite", api: "node ." },
      }),
    });

    expect(await dryRun(dir)).toContain(`muxa -c 'npm run web' web -c 'npm run api' api`);
  });
});

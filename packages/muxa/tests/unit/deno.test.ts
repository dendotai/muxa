import * as fs from "node:fs";
import * as path from "node:path";
import { withFakePackageManager } from "@tests/helpers/fake-package-manager";
import {
  cleanupFixture,
  createPackageJson,
  createTempWorkspace,
  writeDenoConfig,
} from "@tests/helpers/fixture-helpers";
import { afterEach, describe, expect, it } from "vitest";
import { dirLayout } from "@/dir-layout";
import { detectPackageManager, validateDenoTask } from "@/package-manager";
import { readSettings, resolveProcessListTitle } from "@/settings";
import { discoverWorkspaces } from "@/workspace";

let dir: string;
afterEach(() => cleanupFixture(dir));

/** discoverWorkspaces reads the current directory and finds deno with `which` */
async function discoverIn(cwd: string) {
  const previous = { cwd: process.cwd(), PATH: process.env.PATH };
  return withFakePackageManager("deno", (PATH) => {
    process.env.PATH = PATH;
    process.chdir(cwd);
    try {
      return discoverWorkspaces();
    } finally {
      process.chdir(previous.cwd);
      process.env.PATH = previous.PATH;
    }
  });
}

const namesOf = (packages: Map<string, { name: string; path: string }>) =>
  [...new Set([...packages.values()].map((p) => `${p.name} ${p.path}`))].sort();

describe("Deno: package manager", () => {
  it("picks deno from deno.lock", () => {
    dir = createTempWorkspace();
    fs.writeFileSync(path.join(dir, "deno.lock"), "{}");
    const pm = detectPackageManager(dir);
    expect(pm.type).toBe("deno");
    expect(pm.runCommand).toBe("deno task");
  });

  it.each(["deno.json", "deno.jsonc"])("picks deno from a workspace field in %s", (file) => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", `{\n  // members\n  "workspace": ["./a",],\n}\n`, file);
    expect(detectPackageManager(dir).type).toBe("deno");
  });

  it.each(["deno.json", "deno.jsonc"])("picks deno from %s with no package.json", (file) => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { tasks: { dev: "echo" } }, file);
    expect(detectPackageManager(dir).type).toBe("deno");
  });

  it("leaves a deno.json with no workspace field beside a package.json to npm", () => {
    dir = createTempWorkspace();
    createPackageJson(dir, ".", "root");
    writeDenoConfig(dir, ".", { tasks: { dev: "echo" } });
    expect(detectPackageManager(dir).type).toBe("npm");
  });

  it("picks the lockfile's manager over a Deno workspace", () => {
    dir = createTempWorkspace();
    fs.writeFileSync(path.join(dir, "pnpm-lock.yaml"), "");
    writeDenoConfig(dir, ".", { workspace: ["./a"] });
    const pm = detectPackageManager(dir);
    expect(pm.missing ?? pm.type).toBe("pnpm");
  });

  it("picks deno over the packageManager field", () => {
    dir = createTempWorkspace();
    createPackageJson(dir, ".", "root", { packageManager: "pnpm@9.0.0" });
    writeDenoConfig(dir, ".", { workspace: ["./a"] });
    expect(detectPackageManager(dir).type).toBe("deno");
  });

  it("stays deno, with no npm fallback, when deno is not in PATH", () => {
    dir = createTempWorkspace();
    fs.writeFileSync(path.join(dir, "deno.lock"), "{}");
    const previous = process.env.PATH;
    process.env.PATH = "";
    try {
      const pm = detectPackageManager(dir);
      expect(pm).toMatchObject({ type: "deno", available: false, missing: undefined });
    } finally {
      process.env.PATH = previous;
    }
  });
});

describe("Deno: workspace members", () => {
  it("finds members with deno.json, package.json, or both, and skips one with no name", async () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { workspace: ["./packages/*", "./tools/cli"] });
    writeDenoConfig(dir, "packages/api", `{ "name": "@app/api", /* c */ "tasks": {}, }`);
    createPackageJson(dir, "packages/web", "@app/web");
    writeDenoConfig(dir, "packages/both", { name: "@app/both-deno" });
    createPackageJson(dir, "packages/both", "@app/both-npm");
    writeDenoConfig(dir, "packages/nameless", { tasks: {} });
    writeDenoConfig(dir, "tools/cli", { name: "@app/cli" }, "deno.jsonc");

    const workspace = await discoverIn(dir);

    expect(workspace.type).toBe("deno");
    expect(namesOf(workspace.packages)).toEqual([
      "@app/api packages/api",
      "@app/both-deno packages/both",
      "@app/cli tools/cli",
      "@app/web packages/web",
      `root .`,
    ]);
    expect(workspace.packages.get("api")?.name).toBe("@app/api");
  });

  it("keeps pnpm-workspace.yaml for the package lookup beside a Deno workspace", async () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { workspace: ["./deno/*"] });
    fs.writeFileSync(path.join(dir, "pnpm-workspace.yaml"), "packages:\n  - 'pnpm/*'\n");
    createPackageJson(dir, "pnpm/web", "@app/web");
    writeDenoConfig(dir, "deno/api", { name: "@app/api" });

    const workspace = await discoverIn(dir);

    expect(workspace.type).toBe("pnpm");
    expect(workspace.packages.has("@app/web")).toBe(true);
    expect(workspace.packages.has("@app/api")).toBe(false);
  });

  it("keeps the workspaces of package.json when deno.lock picks deno and deno.json has none", async () => {
    dir = createTempWorkspace();
    fs.writeFileSync(path.join(dir, "deno.lock"), "{}");
    createPackageJson(dir, ".", "root", { workspaces: ["packages/*"] });
    createPackageJson(dir, "packages/web", "@app/web");

    const workspace = await discoverIn(dir);

    expect(workspace.type).toBe("deno");
    expect(namesOf(workspace.packages)).toEqual(["@app/web packages/web", "root ."]);
  });
});

describe("Deno: task check", () => {
  it("accepts a member's deno.json task, its package.json script, and a root task", () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { workspace: ["./api"], tasks: { lint: "deno lint" } });
    writeDenoConfig(dir, "api", { name: "api", tasks: { dev: "deno run main.ts" } });
    createPackageJson(dir, "api", "api", { scripts: { build: "tsc" } });
    const api = path.join(dir, "api");

    for (const task of ["dev", "build", "lint"]) {
      expect(() => validateDenoTask(task, api, "api", dir)).not.toThrow();
    }
  });

  it("names the member's deno.json at the line of tasks, the root tasks, and every task", () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { workspace: ["./api"], tasks: { lint: "deno lint" } });
    writeDenoConfig(
      dir,
      "api",
      `{\n  // the API\n  "name": "api",\n  "tasks": { "dev": "x" }\n}\n`,
    );
    const api = path.join(dir, "api");

    expect(() => validateDenoTask("start", api, "api", dir)).toThrow(
      `Task 'start' not found in api (${path.join(api, "deno.json")}:4) or in the root tasks (${path.join(dir, "deno.json")}:5)\nAvailable tasks: dev, lint`,
    );
  });

  it("names the member's package.json when it has no deno.json", () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { workspace: ["./web"] });
    createPackageJson(dir, "web", "web", { scripts: { dev: "vite" } });
    const web = path.join(dir, "web");

    expect(() => validateDenoTask("start", web, "web", dir)).toThrow(
      `Task 'start' not found in web (${path.join(web, "package.json")}:4)\nAvailable tasks: dev`,
    );
  });
});

describe("Deno: project directory and Settings", () => {
  it.each(["deno.json", "deno.jsonc"])("reads Settings from the muxa key of %s", (file) => {
    dir = createTempWorkspace();
    writeDenoConfig(
      dir,
      ".",
      `{\n  "name": "@app/root",\n  // muxa\n  "muxa": { "mouseScrollSpeed": 2 },\n}\n`,
      file,
    );

    expect(dirLayout(dir).project).toBe(true);
    expect(readSettings(dirLayout(dir))).toEqual({ mouseScrollSpeed: 2 });
    expect(resolveProcessListTitle(dir, {})).toBe("@app/root");
  });

  it("names deno.json in the error for an unknown key", () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { muxa: { mouseScrolSpeed: 1 } });
    expect(() => readSettings(dirLayout(dir))).toThrow(
      "Unknown key 'mouseScrolSpeed' in deno.json",
    );
  });

  it("keeps package.json as the Settings source when both files exist", () => {
    dir = createTempWorkspace();
    createPackageJson(dir, ".", "root", { muxa: { mouseScrollSpeed: 3 } });
    writeDenoConfig(dir, ".", { muxa: { mouseScrollSpeed: 2 } });
    expect(readSettings(dirLayout(dir))).toEqual({ mouseScrollSpeed: 3 });
  });
});

import * as fs from "node:fs";
import * as path from "node:path";
import { discoverWithFake, discoverWithPath } from "@tests/helpers/fake-package-manager";
import {
  cleanupFixture,
  createPackageJson,
  createTempWorkspace,
  writeDenoConfig,
} from "@tests/helpers/fixture-helpers";
import { parseStart } from "@tests/helpers/parse-start";
import { scriptCommand } from "@tests/helpers/script-command";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dirLayout } from "@/dir-layout";
import { planProcesses } from "@/processes";
import { readSettings, resolveProcessListTitle } from "@/settings";
import { DENO_MISSING_ERROR, discoverWorkspaces } from "@/workspace";

let dir: string;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  cleanupFixture(dir);
});

const discoverIn = (cwd: string) => discoverWithFake("deno", cwd);

const namesOf = (packages: Map<string, { name: string; path: string }>) =>
  [...new Set([...packages.values()].map((p) => `${p.name} ${p.path}`))].sort();

describe("Deno: package manager", () => {
  it("runs tasks with deno task when deno.lock names Deno", async () => {
    dir = createTempWorkspace();
    fs.writeFileSync(path.join(dir, "deno.lock"), "{}");
    writeDenoConfig(dir, ".", { tasks: { dev: "deno run main.ts" } });
    const workspace = await discoverIn(dir);
    expect(workspace.namedManager).toBe("deno");
    expect(scriptCommand(workspace, ".", "dev").command).toBe("deno task dev");
  });

  it.each(["deno.json", "deno.jsonc"])("names Deno from a workspace field in %s", (file) => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", `{\n  // members\n  "workspace": ["./a",],\n}\n`, file);
    expect(discoverWorkspaces(dir).namedManager).toBe("deno");
  });

  it.each(["deno.json", "deno.jsonc"])("names Deno from %s with no package.json", (file) => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { tasks: { dev: "echo" } }, file);
    expect(discoverWorkspaces(dir).namedManager).toBe("deno");
  });

  it("leaves a deno.json with no workspace field beside a package.json to npm", () => {
    dir = createTempWorkspace();
    createPackageJson(dir, ".", "root", { scripts: { dev: "vite" } });
    writeDenoConfig(dir, ".", { tasks: { dev: "echo" } });
    const workspace = discoverWorkspaces(dir);
    expect(workspace.namedManager).toBeNull();
    expect(scriptCommand(workspace, ".", "dev").command).toBe("npm run dev");
  });

  it.each(["{ broken", "[]", "null"])(
    "passes over a deno.json that holds %s, and says so with MUXA_DEBUG",
    (config) => {
      dir = createTempWorkspace();
      writeDenoConfig(dir, ".", config);
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(discoverWorkspaces(dir).namedManager).toBeNull();
      expect(error).not.toHaveBeenCalled();

      vi.stubEnv("MUXA_DEBUG", "1");
      discoverWorkspaces(dir);
      expect(error).toHaveBeenCalledWith(`[deno] Failed to read ${path.join(dir, "deno.json")}`);
    },
  );

  it("passes over a deno.json it cannot read", () => {
    dir = createTempWorkspace();
    fs.mkdirSync(path.join(dir, "deno.json"));
    expect(discoverWorkspaces(dir).namedManager).toBeNull();
  });

  it("names the lockfile's manager over a Deno workspace", () => {
    dir = createTempWorkspace();
    fs.writeFileSync(path.join(dir, "pnpm-lock.yaml"), "");
    writeDenoConfig(dir, ".", { workspace: ["./a"] });
    expect(discoverWorkspaces(dir).namedManager).toBe("pnpm");
  });

  it("names Deno over the packageManager field", () => {
    dir = createTempWorkspace();
    createPackageJson(dir, ".", "root", { packageManager: "pnpm@9.0.0" });
    writeDenoConfig(dir, ".", { workspace: ["./a"] });
    expect(discoverWorkspaces(dir).namedManager).toBe("deno");
  });

  it("stops on a task, with no npm fallback, when deno is not in PATH", () => {
    dir = createTempWorkspace();
    fs.writeFileSync(path.join(dir, "deno.lock"), "{}");
    writeDenoConfig(dir, ".", { tasks: { dev: "deno run main.ts" } });
    const workspace = discoverWithPath(dir, "");
    expect(workspace.fallbackWarning).toBeUndefined();
    expect(() => scriptCommand(workspace, ".", "dev")).toThrow(DENO_MISSING_ERROR);
  });

  it.each([
    ["a wrong Package name", ["-s", "nope", "dev"]],
    ["an earlier -w with a wrong Package name", ["-w", "nope", "ls", "-s", ".", "dev"]],
    ["a Compose service, whose docker call would fail", ["-d", "db", "-s", ".", "dev"]],
  ])("names the missing Deno before %s", (_, args) => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { tasks: { dev: "deno run main.ts" } });
    const workspace = discoverWithPath(dir, "");
    expect(() => planProcesses(parseStart(args), workspace, dir)).toThrow(DENO_MISSING_ERROR);
  });

  it("names the missing Deno, not the missing workspace config, for a Package script", () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { tasks: { dev: "deno run main.ts" } });
    const workspace = discoverWithPath(dir, "");
    expect(workspace.type).toBeNull();
    expect(() => planProcesses(parseStart(["-s", "api", "dev"]), workspace, dir)).toThrow(
      DENO_MISSING_ERROR,
    );
  });
});

describe("Deno: workspace members", () => {
  it("reads the members of a workspace object", () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { workspace: { members: ["./a"] } });
    writeDenoConfig(dir, "a", { name: "@acme/a" });
    expect(namesOf(discoverWorkspaces(dir).packages)).toContain("@acme/a a");
  });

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
  it("accepts a member's deno.json task, its package.json script, and a root task", async () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { workspace: ["./api"], tasks: { lint: "deno lint" } });
    writeDenoConfig(dir, "api", { name: "api", tasks: { dev: "deno run main.ts" } });
    createPackageJson(dir, "api", "api", { scripts: { build: "tsc" } });
    const workspace = await discoverIn(dir);

    for (const task of ["dev", "build", "lint"]) {
      expect(scriptCommand(workspace, "api", task)).toMatchObject({
        command: `deno task ${task}`,
        dir: path.join(dir, "api"),
      });
    }
  });

  it("names the member's deno.json at the line of tasks, the root tasks, and every task", async () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { workspace: ["./api"], tasks: { lint: "deno lint" } });
    writeDenoConfig(
      dir,
      "api",
      `{\n  // the API\n  "name": "api",\n  "tasks": { "dev": "x" }\n}\n`,
    );
    const api = path.join(dir, "api");

    const workspace = await discoverIn(dir);

    expect(() => scriptCommand(workspace, "api", "start")).toThrow(
      `Task 'start' not found in api (${path.join(api, "deno.json")}:4) or in the root tasks (${path.join(dir, "deno.json")}:5)\nAvailable tasks: dev, lint`,
    );
  });

  it("says that no tasks are defined when there are none", async () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", {});
    const workspace = await discoverIn(dir);
    expect(() => scriptCommand(workspace, ".", "dev")).toThrow(/\nNo tasks defined$/);
  });

  it("names the member's package.json when it has no deno.json", async () => {
    dir = createTempWorkspace();
    writeDenoConfig(dir, ".", { workspace: ["./web"] });
    createPackageJson(dir, "web", "web", { scripts: { dev: "vite" } });
    const web = path.join(dir, "web");

    const workspace = await discoverIn(dir);

    expect(() => scriptCommand(workspace, "web", "start")).toThrow(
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

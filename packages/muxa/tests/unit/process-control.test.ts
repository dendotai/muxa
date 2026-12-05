import * as fs from "node:fs";
import * as path from "node:path";
import { cleanupFixture, createRootPackageWorkspace } from "@tests/helpers/fixture-helpers";
import { lsJson, scriptedDekit } from "@tests/helpers/scripted-dekit";
import { afterEach, expect, it } from "vitest";
import { controlProcess } from "@/process-control";

let toDelete: string[] = [];
afterEach(() => {
  toDelete.forEach(cleanupFixture);
  toDelete = [];
});

/** A folder with a runner root under `dev`, as after a start */
const folderRunning = () => {
  const cwd = createRootPackageWorkspace();
  toDelete.push(cwd);
  fs.mkdirSync(path.join(cwd, ".muxa", "dev"), { recursive: true });
  fs.writeFileSync(path.join(cwd, ".muxa", "dev", "dekit.yaml"), "");
  return cwd;
};

it("stops with dekit's error when dekit does not answer the command", () => {
  const cwd = folderRunning();
  const dekit = scriptedDekit({
    read: () => lsJson({ path: "web", state: "ready", live: true, spec: { label: "web" } }),
    fail: () => "Error: socket closed",
  });
  expect(() => controlProcess(cwd, "restart", "web", dekit)).toThrow(
    "muxa cannot reach the muxa that runs 'web': Error: socket closed",
  );
});

it("names the running processes when none has the name", () => {
  const cwd = folderRunning();
  const dekit = scriptedDekit({
    read: () =>
      lsJson(
        { path: "web", state: "ready", spec: { label: "web" } },
        { path: "db", state: "ready", spec: { label: "db *", tags: ["added-dependency"] } },
      ),
  });
  expect(() => controlProcess(cwd, "stop", "api", dekit)).toThrow(
    "No muxa in this folder runs 'api'. Start it with muxa first.\nRunning processes: web, db",
  );
});

it("acts on an added dependency by its name without the ` *`", () => {
  const cwd = folderRunning();
  const dekit = scriptedDekit({
    read: () =>
      lsJson({ path: "db", state: "ready", spec: { label: "db *", tags: ["added-dependency"] } }),
  });
  controlProcess(cwd, "restart", "db", dekit);
  expect(dekit.calls).toEqual(["ls --json", "restart db"]);
});

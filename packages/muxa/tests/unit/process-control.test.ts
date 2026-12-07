import * as fs from "node:fs";
import * as path from "node:path";
import { recordedContext } from "@tests/helpers/command-context";
import { createRootDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { lsJson, scriptedDekit } from "@tests/helpers/scripted-dekit";
import { afterEach, expect, it } from "vitest";
import { controlProcess } from "@/processes";

afterEach(deleteCreatedDirs);

/** A directory with a runner root under each title, as after a start */
const dirRunning = (...titles: string[]) => {
  const cwd = createRootDir();
  for (const title of titles.length > 0 ? titles : ["dev"]) {
    fs.mkdirSync(path.join(cwd, ".muxa", "runners", title), { recursive: true });
    fs.writeFileSync(path.join(cwd, ".muxa", "runners", title, "dekit.yaml"), "");
  }
  return cwd;
};

const web = (taskPath = "web") => ({
  path: taskPath,
  state: "ready",
  live: true,
  spec: { label: "web" },
});

it("acts on the process through dekit's command of the same name, and says so", () => {
  const dekit = scriptedDekit({ read: () => lsJson(web()) });
  const context = recordedContext(dirRunning(), { dekit });
  expect(controlProcess(context, "stop", "web")).toBe(0);
  expect(dekit.calls).toEqual(["ls --json", "stop web"]);
  expect(context.lines).toEqual(["log: Stopped web"]);
});

it("stops with dekit's error when dekit does not answer the command", () => {
  const dekit = scriptedDekit({ read: () => lsJson(web()), fail: () => "Error: socket closed" });
  expect(() => controlProcess(recordedContext(dirRunning(), { dekit }), "restart", "web")).toThrow(
    "muxa cannot reach the muxa that runs 'web': Error: socket closed",
  );
});

it("names the running processes when none has the name", () => {
  const dekit = scriptedDekit({
    read: () =>
      lsJson(
        { path: "web", state: "ready", spec: { label: "web" } },
        { path: "db", state: "ready", spec: { label: "db *", tags: ["added-dependency"] } },
      ),
  });
  expect(() => controlProcess(recordedContext(dirRunning(), { dekit }), "stop", "api")).toThrow(
    "No muxa in this directory runs 'api'. Start it with muxa first.\nRunning processes: web, db",
  );
});

it("stops on a name that two runners of the directory have", () => {
  const dekit = scriptedDekit({ read: () => lsJson(web()) });
  const context = recordedContext(dirRunning("first", "second"), { dekit });
  expect(() => controlProcess(context, "restart", "web")).toThrow(
    "'web' runs in 2 muxa sessions in this directory. Quit all but one, then run the command again.",
  );
});

it("stops on a name that two processes of one runner have", () => {
  const dekit = scriptedDekit({ read: () => lsJson(web(), web("web_2_")) });
  expect(() => controlProcess(recordedContext(dirRunning(), { dekit }), "start", "web")).toThrow(
    "2 processes are named 'web'. Start each with its own name.",
  );
});

it("acts on an added dependency by its name without the ` *`", () => {
  const dekit = scriptedDekit({
    read: () =>
      lsJson({ path: "db", state: "ready", spec: { label: "db *", tags: ["added-dependency"] } }),
  });
  const context = recordedContext(dirRunning(), { dekit });
  controlProcess(context, "restart", "db");
  expect(dekit.calls).toEqual(["ls --json", "restart db"]);
  expect(context.lines).toEqual(["log: Restarted db"]);
});

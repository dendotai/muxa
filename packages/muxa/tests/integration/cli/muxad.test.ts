import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { exitOnSignal, muxaPath, muxaRuntime } from "@tests/helpers/constants";
import {
  cleanupFixture,
  createRootPackageWorkspace,
  createTempWorkspace,
} from "@tests/helpers/fixture-helpers";
import { dekitConfigOf, runMuxa } from "@tests/helpers/muxa-runner";
import { trackProcess } from "@tests/helpers/process-cleanup";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it } from "vitest";

let toDelete: string[] = [];
afterEach(() => {
  toDelete.forEach(cleanupFixture);
  toDelete = [];
});

describe("muxad in dekit.yaml", () => {
  it("is added when the runner loads, as muxa's own program with MUXA_MUXAD in the runner root", async () => {
    const cwd = createRootPackageWorkspace();
    toDelete.push(cwd);
    const result = await runMuxa(["-c", "echo hi", "web"], { cwd });
    expect(result.code).toBe(0);
    const dekit = dekitConfigOf(result.stdout);
    if (!dekit) throw new Error(`no dekit.yaml in:\n${result.stdout}`);

    expect(Object.keys(dekit.config.tasks ?? {})).toEqual(["web"]);
    expect(dekit.config.on_init).toEqual({
      command: "batch",
      commands: [
        // `dekit down` keeps the added task for the next load
        { command: "remove", target: "@muxa/muxad" },
        {
          command: "add",
          target: "@muxa/muxad",
          spec: {
            cmd: [expect.any(String), path.resolve(muxaPath)],
            cwd: dekit.root,
            env: { MUXA_MUXAD: "1" },
          },
        },
      ],
    });
  });
});

it("keeps the log files of its runner root under their limits when dekit starts it", async () => {
  const root = createTempWorkspace("muxa-muxad");
  toDelete.push(root);
  const log = path.join(root, "web.log");
  fs.writeFileSync(log, "x".repeat(1000));
  const limits = { maxSizePerProcess: 2000, maxSizeTotal: 100_000 };
  fs.writeFileSync(
    path.join(root, "muxad.json"),
    JSON.stringify({ logDir: root, logFiles: [log], limits }),
  );

  const muxad = spawn(muxaRuntime, [muxaPath], {
    cwd: root,
    env: { ...process.env, ...exitOnSignal, MUXA_MUXAD: "1" },
    stdio: "ignore",
  });
  trackProcess(muxad);
  await waitUntil(() => fs.existsSync(`${log}.1`), "muxad rotates the log file");
  expect(fs.statSync(`${log}.1`).size).toBe(1000);
  const exited = once(muxad, "exit");
  muxad.kill();
  await exited;
});

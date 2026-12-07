import * as fs from "node:fs";
import * as path from "node:path";
import { cleanupFixture, createRootPackageWorkspace } from "@tests/helpers/fixture-helpers";
import { processesOf, runMuxa } from "@tests/helpers/muxa-runner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { imageCommand, volumePrefix } from "@/image";

describe("muxa -i, Docker images", () => {
  let dir: string;

  beforeEach(() => {
    // muxa runs in the real path: on macOS the temporary directory is a link
    dir = fs.realpathSync(createRootPackageWorkspace());
  });

  afterEach(() => {
    cleanupFixture(dir);
  });

  it("runs each image as a process named after it, beside other processes", async () => {
    const result = await runMuxa(
      [
        "-i",
        "POSTGRES_PASSWORD=password",
        "postgres:16",
        "-i",
        "redis:7",
        "cache",
        "-c",
        "echo web",
        "web",
      ],
      { cwd: dir },
    );

    expect(result.stderr).toBe("");
    expect(processesOf(result.stdout)).toEqual([
      {
        name: "postgres",
        command: imageCommand(
          "postgres:16",
          ["POSTGRES_PASSWORD=password"],
          volumePrefix(dir, "postgres", "postgres:16"),
        ),
        dir,
        log: path.join(dir, ".muxa/logs/postgres.log"),
      },
      {
        name: "cache",
        command: imageCommand("redis:7", [], volumePrefix(dir, "cache", "redis:7")),
        dir,
        log: path.join(dir, ".muxa/logs/cache.log"),
      },
      { name: "web", command: "echo web", dir, log: path.join(dir, ".muxa/logs/web.log") },
    ]);
  });
});

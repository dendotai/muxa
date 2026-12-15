import { createRootDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { runMuxa } from "@tests/helpers/muxa-runner";
import { afterEach, describe, expect, it } from "vitest";

afterEach(deleteCreatedDirs);

describe("CLI > muxa --dry-run", () => {
  it("prints what would start with no terminal, inside a process that muxa runs", async () => {
    const result = await runMuxa(["-c", "echo 1", "web", "--dry-run"], {
      cwd: createRootDir(),
      env: { MUXA_RUNNING: "1" },
    });
    expect(result).toEqual({
      code: 0,
      stderr: "",
      stdout: "muxa would start 1 process:\n\nweb\n  command:    echo 1\n  directory:  .\n",
    });
  });

  it("exits with 1 on the error of a start", async () => {
    const result = await runMuxa(["--dry-run", "-s", "nope", "dev"], { cwd: createRootDir() });
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/^Error: /);
    expect(result.stdout).toBe("");
  });
});

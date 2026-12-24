import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createTempWorkspace } from "@tests/helpers/fixture-helpers";
import stopRunnersOfKilledRuns from "@tests/stop-runners-of-killed-runs";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

it("starts a run beside another run's directory that is gone, and one whose runners dekit cannot list", () => {
  const systemTempDir = createTempWorkspace("system-temp");
  const { pid } = spawnSync(process.execPath, ["--version"]);
  const ofEndedRun = (name: string) => path.join(systemTempDir, `test-run-${pid}-${name}`);
  // A listed directory that is gone, as when another project's run deletes it between the two reads
  fs.symlinkSync(path.join(systemTempDir, "gone"), ofEndedRun("gone"));
  fs.mkdirSync(ofEndedRun("broken"));
  // dekit keeps its list in a directory of this name
  fs.writeFileSync(path.join(ofEndedRun("broken"), `dekit-${os.userInfo().uid}`), "");
  vi.stubEnv("TMPDIR", systemTempDir);

  expect(stopRunnersOfKilledRuns).not.toThrow();
});

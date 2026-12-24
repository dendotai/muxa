import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { stopRunnersOfKilledRuns } from "@tests/clean-up-after-run";
import { createTempWorkspace } from "@tests/helpers/fixture-helpers";
import { expect, it } from "vitest";

it("starts a run beside another run's directory that is gone, and one whose runners dekit cannot list", () => {
  const systemTempDir = createTempWorkspace("system-temp");
  // A listed directory that is gone, as when another project's run ends between the two reads
  fs.symlinkSync(path.join(systemTempDir, "gone"), path.join(systemTempDir, "vitest-run-gone"));
  const broken = path.join(systemTempDir, "vitest-run-broken");
  fs.mkdirSync(broken);
  // dekit keeps its list in a directory of this name
  fs.writeFileSync(path.join(broken, `dekit-${os.userInfo().uid}`), "");

  expect(() => stopRunnersOfKilledRuns(systemTempDir)).not.toThrow();
});

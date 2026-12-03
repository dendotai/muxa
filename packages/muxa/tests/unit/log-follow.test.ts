import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";
import { cleanupFixture, createTempWorkspace } from "@tests/helpers/fixture-helpers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOG_START, newOutput, RotatedFiles } from "@/log-follow";

afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
});

/** Run `rotate` when muxa next opens `file`, between two of its own steps */
function beforeNextOpen(file: string, rotate: () => void) {
  const openSync = fs.openSync;
  let armed = true;
  vi.spyOn(fs, "openSync").mockImplementation((...args: Parameters<typeof openSync>) => {
    if (armed && args[0] === file) {
      armed = false;
      rotate();
    }
    return openSync(...args);
  });
  // `import * as fs` in muxa's modules reads the patched function only after this
  syncBuiltinESMExports();
}

describe("newOutput", () => {
  it("prints each line once when a rotation comes between a look for a .log.1 file and a read", async () => {
    const dir = createTempWorkspace("muxa-log-follow");
    const log = path.join(dir, "web.log");
    fs.writeFileSync(log, "start\n1\n");
    const rotated = new RotatedFiles(log, LOG_START, undefined, {
      maxSize: Infinity,
      onLost: () => expect.unreachable(),
    });
    const output = newOutput(log, rotated);
    let text = "";
    try {
      text += (await output.next()).value?.toString() ?? "";
      expect(text).toBe("start\n1\n");
      beforeNextOpen(log, () => {
        fs.appendFileSync(log, "2\n");
        fs.copyFileSync(log, `${log}.1`);
        fs.truncateSync(log);
        fs.appendFileSync(log, "3\n");
      });
      // An empty buffer comes after each look that finds nothing new
      for (let looks = 0; !text.includes("3\n") && looks < 20; looks++)
        text += (await output.next()).value?.toString() ?? "";
    } finally {
      await output.return(undefined);
      cleanupFixture(dir);
    }
    expect(text).toBe("start\n1\n2\n3\n");
  });
});

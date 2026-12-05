import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The integration tests start the built dist/index.js, so each run builds it from the current source first */
export default function buildMuxa(): void {
  const result = spawnSync("bun", ["run", "build"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) {
    const reason = result.error?.message ?? (result.stderr || result.stdout).trim();
    throw new Error(`muxa's build failed, so no test ran: ${reason}`);
  }
}

import { spawnSync } from "node:child_process";

/**
 * The comparison with the real muxa starts its dist/index.js, so each run builds it from the
 * current source first, as `bun run generate` does. muxa's own global setup imports `@/`, which
 * is this app's `src/` here, so this project cannot run it.
 */
export default function setup(): void {
  const result = spawnSync("bun", ["run", "--filter=@den-ai/muxa", "build"], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    const reason = result.error?.message ?? (result.stderr || result.stdout).trim();
    throw new Error(`muxa's build failed, so no test ran: ${reason}`);
  }
}

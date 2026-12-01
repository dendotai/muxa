import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/**
 * Runs `run` with a `docker` script at the front of the PATH it gets. The script answers
 * `docker compose config --format json` with `config`, as JSON, or, for a string, prints it to
 * stderr and fails, as Compose does with no Compose file. Test mode runs no other docker command.
 */
export async function withFakeDocker<T>(
  config: object | string,
  run: (PATH: string) => T | Promise<T>,
): Promise<T> {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), "muxa-fake-docker-"));
  try {
    const answer = path.join(binDir, "answer");
    fs.writeFileSync(answer, typeof config === "string" ? config : JSON.stringify(config));
    const configReply =
      typeof config === "string" ? `cat '${answer}' >&2; exit 14` : `cat '${answer}'; exit 0`;
    fs.writeFileSync(
      path.join(binDir, "docker"),
      `#!/bin/sh\nif [ "$*" = "compose config --format json" ]; then ${configReply}; fi\nexit 1\n`,
      { mode: 0o755 },
    );
    return await run([binDir, process.env.PATH].filter(Boolean).join(path.delimiter));
  } finally {
    fs.rmSync(binDir, { recursive: true, force: true });
  }
}

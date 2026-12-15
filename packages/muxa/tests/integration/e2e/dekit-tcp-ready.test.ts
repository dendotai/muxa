import * as fs from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import * as path from "node:path";
import { createRootDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { quit, runInTerminal } from "@tests/helpers/terminal-runner";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(deleteCreatedDirs);

// Each run starts dekit and waits for its screen, which takes longer than a test-mode run
vi.setConfig({ testTimeout: 15000 });

/**
 * A server on the port of its first argument. As Docker does on a published port before the
 * container listens, it accepts the first connections and closes them at once.
 */
const CLOSES_FIRST_CONNECTIONS = `
import { appendFileSync } from "node:fs";
import { createServer } from "node:net";
let connections = 0;
createServer((socket) => {
  socket.on("error", () => {});
  if (++connections > 2) return appendFileSync("events", "db answers\\n");
  appendFileSync("events", "db closes\\n");
  socket.destroy();
}).listen(Number(process.argv[2]), "127.0.0.1");
`;

describe("--ready tcp:", () => {
  it("passes once a connection stays open, not at the first one that the port accepts", async () => {
    const cwd = createRootDir({ muxa: { processListTitle: "dev" } });
    fs.writeFileSync(path.join(cwd, "db.mjs"), CLOSES_FIRST_CONNECTIONS);
    const port = await freePort();
    const run = runInTerminal(
      [
        ...["-c", `node db.mjs ${port}`, "db", "--ready", `tcp:${port}`],
        ...["-c", "echo 'api starts' >> events", "api", "--dep", "db"],
      ],
      { cwd },
    );
    const events = () => {
      const file = path.join(cwd, "events");
      return fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n") : [];
    };
    await waitUntil(() => events().includes("api starts"), "api starts", 10000);

    expect(events()).toEqual(["db closes", "db closes", "db answers", "api starts"]);
    expect(await quit(run)).toBe(0);
  });
});

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

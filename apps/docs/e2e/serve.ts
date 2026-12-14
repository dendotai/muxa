// Builds the site and serves the staged files with Wrangler as the host does, for the HTTP tests and the browser tests.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const appDir = join(import.meta.dirname, "..");

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("the port check got no TCP port");
  const { port } = address;
  server.close();
  await once(server, "close");
  return port;
}

export async function buildAndServe(): Promise<{ origin: string; stop: () => Promise<void> }> {
  const build = spawnSync("bun", ["run", "build"], { cwd: appDir, stdio: "inherit" });
  if (build.status !== 0) throw new Error(`the site build failed with exit code ${build.status}`);
  const port = await freePort();
  // wrangler's default inspector port is fixed (9229), so a second `wrangler dev` on the machine fails to bind it
  const inspectorPort = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  let output = "";
  let exitReason: string | undefined;
  const wrangler: ChildProcess = spawn(
    "bunx",
    [
      "wrangler",
      "dev",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      String(inspectorPort),
    ],
    { cwd: appDir, stdio: ["ignore", "pipe", "pipe"] },
  );
  const tap = (chunk: Buffer) => {
    output += chunk;
    process.stderr.write(chunk);
  };
  wrangler.stdout?.on("data", tap);
  wrangler.stderr?.on("data", tap);
  wrangler.on("error", (error) => (exitReason = error.message));
  wrangler.on(
    "exit",
    (code, signal) => (exitReason = signal ? `signal ${signal}` : `code ${code}`),
  );
  const stop = async () => {
    if (wrangler.exitCode !== null || wrangler.signalCode !== null) return;
    const exited = once(wrangler, "exit");
    wrangler.kill();
    await exited;
  };
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (exitReason)
      throw new Error(
        `wrangler dev exited with ${exitReason} before it answered on ${origin}:\n${output}`,
      );
    const answered = await fetch(origin).then(
      () => true,
      () => false,
    );
    if (answered) return { origin, stop };
    await sleep(250);
  }
  await stop();
  throw new Error(`wrangler dev did not answer on ${origin} within 30 s:\n${output}`);
}

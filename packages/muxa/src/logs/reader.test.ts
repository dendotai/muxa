import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { Writable } from "node:stream";
import { createTempDir, deleteCreatedDirs } from "@tests/helpers/fixture-helpers";
import { waitUntil } from "@tests/helpers/wait-until";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readerCheck, stdoutLogOutput } from "./reader";

let toClose: number[] = [];
afterEach(() => {
  for (const fd of toClose) fs.closeSync(fd);
  toClose = [];
  vi.unstubAllEnvs();
  deleteCreatedDirs();
});

describe("stdoutLogOutput", () => {
  /** An output whose writes fail with this error, as a stream gives it: to the write and as an event */
  const failing = (code: string) => {
    const writes: string[] = [];
    const out = new Writable({
      write(chunk, _, done) {
        writes.push(chunk.toString());
        done(Object.assign(new Error(code), { code }));
      },
    });
    return { output: stdoutLogOutput(out as unknown as NodeJS.WriteStream), writes };
  };

  it.each([
    ["EPIPE", 0],
    ["ENOSPC", 1],
  ])("ends on %s with code %s, and writes no more", async (code, exitCode) => {
    const { output, writes } = failing(code);
    expect(output.exitCode()).toBeUndefined();
    await output.write("1\n");
    expect(output.exitCode()).toBe(exitCode);
    await output.write("2\n");
    expect(writes).toEqual(["1\n"]);
  });
});

describe("readerCheck", () => {
  /** The write end of a named pipe whose reader is this process */
  const pipe = () => {
    const file = path.join(createTempDir("muxa-pipe"), "pipe");
    execFileSync("mkfifo", [file]);
    const reader = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    const writer = fs.openSync(file, "w");
    toClose.push(reader, writer);
    return writer;
  };

  it("checks nothing for a file, which no reader closes", () => {
    const fd = fs.openSync(path.join(createTempDir("muxa-out"), "out"), "w");
    toClose.push(fd);
    const closed = vi.fn();
    readerCheck(closed, fd)();
    expect(closed).not.toHaveBeenCalled();
  });

  it("takes only a closed pipe for a reader that is gone", () => {
    const writer = pipe();
    const closed = vi.fn();
    const check = readerCheck(closed, writer, "darwin");
    check();
    fs.closeSync(writer);
    toClose = toClose.filter((fd) => fd !== writer);
    // A write to an fd that is no longer open fails with EBADF
    check();
    expect(closed).not.toHaveBeenCalled();
  });

  describe("on Linux", () => {
    /** A `tail` that keeps its arguments, then runs `script` */
    const withTail = (script: string) => {
      const bin = createTempDir("muxa-fake-tail");
      const started = path.join(bin, "started");
      fs.writeFileSync(
        path.join(bin, "tail"),
        `#!/bin/sh\necho "$$ $*" > '${started}'\n${script}\n`,
        { mode: 0o755 },
      );
      vi.stubEnv("PATH", [bin, process.env.PATH].join(path.delimiter));
      return { started: () => fs.existsSync(started) && fs.readFileSync(started, "utf8").trim() };
    };
    const isRunning = (pid: number) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };

    it.each([
      ["SIGPIPE, as GNU's tail does", "kill -PIPE $$"],
      ["code 0, as the uutils tail does", "exit 0"],
    ])("takes a tail that ends on %s for a reader that is gone", async (_, script) => {
      withTail(script);
      const closed = vi.fn();
      readerCheck(closed, pipe(), "linux")();
      await waitUntil(() => closed.mock.calls.length > 0, "tail ends");
    });

    it("goes on beside a tail with no --pid, which fails at once", async () => {
      const { started } = withTail("exit 1");
      const closed = vi.fn();
      readerCheck(closed, pipe(), "linux");
      await waitUntil(() => started() !== "" && started() !== false, "tail runs");
      const [pid = ""] = String(started()).split(" ");
      await waitUntil(() => !isRunning(Number(pid)), "tail ends");
      expect(closed).not.toHaveBeenCalled();
    });

    it("goes on where there is no tail, and where the temporary directory is missing", async () => {
      const closed = vi.fn();
      const fd = pipe();
      vi.stubEnv("PATH", "/nonexistent");
      readerCheck(closed, fd, "linux")();
      vi.stubEnv("TMPDIR", "/nonexistent");
      readerCheck(closed, fd, "linux")();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(closed).not.toHaveBeenCalled();
    });

    it("ends tail when muxa exits, and follows a file of its own", async () => {
      const { started } = withTail("exec sleep 60");
      const before = process.listeners("exit");
      readerCheck(() => {}, pipe(), "linux");
      await waitUntil(() => String(started()).includes("-f"), "tail runs");
      const [pid, ...args] = String(started()).split(" ");
      expect(args).toEqual(["-f", "-s", "0.1", `--pid=${process.pid}`, "/dev/fd/3"]);

      const [onExit] = process.listeners("exit").filter((listener) => !before.includes(listener));
      onExit?.(0);
      await waitUntil(() => !isRunning(Number(pid)), "tail ends");
    });
  });
});

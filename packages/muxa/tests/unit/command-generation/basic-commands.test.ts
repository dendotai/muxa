import { startProcesses } from "@tests/helpers/start-config";
import { describe, expect, it } from "vitest";

describe("Command Generation > Basic Commands", () => {
  it("should generate simple basic commands", async () => {
    const result = await startProcesses(["echo hello", "echo world"]);
    expect(result.processes).toMatchObject([
      { name: "echo hello", command: "echo hello", dir: process.cwd() },
      { name: "echo world", command: "echo world", dir: process.cwd() },
    ]);
  });

  it("should generate advanced commands with -c", async () => {
    const result = await startProcesses(["-c", "echo hello", "-c", "echo world"]);
    expect(result.processes).toMatchObject([
      { name: "echo hello", command: "echo hello" },
      { name: "echo world", command: "echo world" },
    ]);
  });

  it("should generate commands with names", async () => {
    const result = await startProcesses(["-c", "echo hello", "api", "-c", "echo world", "web"]);
    expect(result.processes).toMatchObject([
      { name: "api", command: "echo hello" },
      { name: "web", command: "echo world" },
    ]);
  });

  it("writes a name and a command with YAML's syntax so that they read back as typed", async () => {
    const command = `echo "a: b" # 'c'`;
    const result = await startProcesses(["-c", command, "x: y"]);
    expect(result.processes).toMatchObject([{ name: "x: y", command }]);
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { headerInput, readmeCommand } from "./readme-command";

const readme = readFileSync(join(import.meta.dirname, "../../../../README.md"), "utf8");

describe("the README header's input", () => {
  test("is the README's example command, with the processes muxa starts for it", () => {
    const command = readmeCommand(readme);
    expect(command).toBe(`muxa -s api dev -s web dev -c "docker compose up postgres" db`);
    const { script } = headerInput(command);
    expect(script.processes.map((process) => process.tabName)).toEqual([
      "api:dev",
      "web:dev",
      "db",
    ]);
    expect(script.processes.every((process) => process.lines.length > 0)).toBe(true);
    expect(script.laterLines.length).toBeGreaterThan(0);
  });

  test("names a process the sample project lacks", () => {
    expect(() => headerInput("muxa -c 'make' build")).toThrow(/no process with the tab name build/);
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { headerInput, readmeCommand } from "./readme-command";

const readme = readFileSync(join(import.meta.dirname, "../../../../README.md"), "utf8");

describe("the README header's input", () => {
  test("is the README's example command, with the tabs muxa starts for it", () => {
    const command = readmeCommand(readme);
    expect(command).toBe(`muxa -s api dev -s web dev -c "docker compose up postgres" db`);
    const { script } = headerInput(command);
    expect(script.tabs.map((tab) => tab.name)).toEqual(["api:dev", "web:dev", "db"]);
    expect(script.tabs.every((tab) => tab.lines.length > 0)).toBe(true);
    expect(script.laterLines.length).toBeGreaterThan(0);
  });

  test("names a tab the sample project lacks", () => {
    expect(() => headerInput("muxa -c 'make' build")).toThrow(/no process for the tab build/);
  });
});

describe("the README", () => {
  test("holds only what npm renders: no Mermaid, alert, relative link, badge or emoji", () => {
    expect(readme).not.toMatch(/```mermaid/);
    expect(readme).not.toMatch(/^> \[!/m);
    const targets = [...readme.matchAll(/\]\(([^)]+)\)|src="([^"]+)"/g)].map((m) => m[1] ?? m[2]);
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.filter((target) => !target?.startsWith("https://"))).toEqual([]);
    expect(readme).not.toMatch(/shields\.io|badge/i);
    expect(readme).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

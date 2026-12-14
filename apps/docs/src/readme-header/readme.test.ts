import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const readme = readFileSync(join(import.meta.dirname, "../../../../README.md"), "utf8");

test("the README, which is also the npm page, holds only what npm renders: no Mermaid, alert, relative link, badge or emoji", () => {
  expect(readme).not.toMatch(/```mermaid/);
  expect(readme).not.toMatch(/^> \[!/m);
  const targets = [...readme.matchAll(/\]\(([^)]+)\)|src="([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  expect(targets.length).toBeGreaterThan(0);
  expect(targets.filter((target) => !target?.startsWith("https://"))).toEqual([]);
  expect(readme).not.toMatch(/shields\.io|badge/i);
  expect(readme).not.toMatch(/\p{Extended_Pictographic}/u);
});

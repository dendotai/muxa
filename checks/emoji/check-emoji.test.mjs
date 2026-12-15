import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "../..");
const SCRIPT = join(import.meta.dirname, "check-emoji.mjs");
const SCRIPTS = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts;

const tempDirs = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true });
});

// A git repo with `tracked` added to its index and `untracked` written after it
function check({ tracked = {}, untracked = {} }) {
  const dir = mkdtempSync(join(tmpdir(), "check-emoji-"));
  tempDirs.push(dir);
  const git = (...args) => spawnSync("git", args, { cwd: dir });
  const write = (files) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(dir, dirname(path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
  };
  git("init", "--quiet");
  write(tracked);
  git("add", ".");
  write(untracked);
  const result = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: "utf8" });
  return { code: result.status, output: result.stdout + result.stderr };
}

describe("`check-emoji.mjs`", () => {
  test("is part of the root `lint` script", () => {
    expect(SCRIPTS["lint:emoji"]).toBe("bun checks/emoji/check-emoji.mjs");
    expect(SCRIPTS.lint).toContain("bun run lint:emoji");
  });

  test("fails on an emoji in a `.md` file and names the file, line and column", () => {
    const { code, output } = check({ tracked: { "docs/guide.md": "# Guide\n\nShip it 🚀 now\n" } });
    expect(code).toBe(1);
    expect(output).toContain("docs/guide.md:3:9: 🚀");
  });

  test("fails on an emoji in a `.mdx` file that git does not track yet", () => {
    const { code, output } = check({ untracked: { "content/index.mdx": "Works ✅\n" } });
    expect(code).toBe(1);
    expect(output).toContain("content/index.mdx:1:7: ✅");
  });

  test("counts a flag, a keycap and a joined sequence as emoji", () => {
    const { code, output } = check({ tracked: { "a.md": "🇬🇪\n1️⃣\n👩‍💻\n" } });
    expect(code).toBe(1);
    expect(output).toContain("a.md:1:1: 🇬🇪");
    expect(output).toContain("a.md:2:1: 1️⃣");
    expect(output).toContain("a.md:3:1: 👩‍💻");
  });

  test("passes text symbols, other file types and ignored files", () => {
    const { code, output } = check({
      tracked: {
        ".gitignore": "out/\n",
        "README.md": "© 2026 muxa™, a → b, a ↔ b, 1. item\n",
        "src/index.ts": "// 🚀\n",
      },
      untracked: { "out/page.md": "🚀\n" },
    });
    expect(output).toBe("");
    expect(code).toBe(0);
  });
});

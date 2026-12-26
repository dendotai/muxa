import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "../..");
const BIOME = join(ROOT, "node_modules/.bin/biome");

// No two paths may differ only in case: a Mac ignores case, so the second file would overwrite the first.
const PASS = [
  "apps/docs/src/components/OptionsTable.tsx",
  "apps/docs/src/components/PageParts.browser.test.tsx",
  "apps/docs/src/components/OAuthButton.tsx",
  "apps/docs/src/hooks/useTheme.ts",
  "apps/docs/src/hooks/useURL.test.tsx",
  "apps/docs/src/lib/layout.shared.tsx",
  "apps/docs/src/lib/markdown-links.ts",
  "apps/docs/src/routes/$.tsx",
  "apps/docs/src/routes/__root.tsx",
  "apps/docs/src/routes/-components/TopNav.tsx",
  "apps/docs/src/routes/-hooks/useSidebar.ts",
  "apps/docs/src/routes/-lib/page-links.ts",
  "apps/docs/src/page-data.d.ts",
  "packages/muxa/src/log-dir/index.ts",
  "packages/muxa/tests/unit/log-dir.test.ts",
  ".claude/hooks/block-pr-until-title-passes-commitlint.mjs",
];

const FAIL = [
  "apps/docs/src/components/theme-select.tsx",
  "apps/docs/src/hooks/use-menu.ts",
  "apps/docs/src/lib/agentFiles.ts",
  "apps/docs/src/lib/agent_links.ts",
  "apps/docs/src/routes/-components/side-bar.tsx",
  "apps/docs/src/routes/-hooks/use-scroll.ts",
  "apps/docs/src/routes/-lib/routeParams.ts",
  "packages/muxa/src/logDir.ts",
  "packages/muxa/src/Runner.ts",
];

// Each path is an empty file in a scratch directory, linted under the repo's `linter` and `overrides`, because the rule reads only a file's name and its directory, and a real misnamed file would fail `bun run lint`.
function flagged(paths) {
  const { linter, overrides } = JSON.parse(readFileSync(join(ROOT, "biome.json"), "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "file-names-"));
  try {
    writeFileSync(join(dir, "biome.json"), JSON.stringify({ linter, overrides }));
    for (const path of paths) {
      mkdirSync(join(dir, dirname(path)), { recursive: true });
      writeFileSync(join(dir, path), "");
    }
    const { stdout } = spawnSync(
      BIOME,
      ["lint", "--reporter=json", "--max-diagnostics=none", ...paths],
      { cwd: dir, encoding: "utf8" },
    );
    return JSON.parse(stdout)
      .diagnostics.filter(({ category }) => category === "lint/style/useFilenamingConvention")
      .map(({ location }) => location.path)
      .sort();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("file names", () => {
  test("lint flags each file whose name breaks the form of its directory", () => {
    expect(flagged([...PASS, ...FAIL])).toEqual([...FAIL].sort());
  });
});

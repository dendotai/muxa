import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  blockedPackages,
  packagesPinnedExactly,
  releaseAgeSeconds,
} from "./update-intermediate-packages.mjs";

const root = join(import.meta.dirname, "../..");

describe("update-intermediate-packages", () => {
  test("runs first in every Renovate rule with tasks, and Renovate is allowed to run it", () => {
    const { packageRules } = JSON.parse(readFileSync(join(root, "renovate.json"), "utf8"));
    const withTasks = packageRules.filter((r) => r.postUpgradeTasks);
    expect(withTasks[0].matchPackageNames).toEqual(["*"]);
    const workflow = parse(readFileSync(join(root, ".github/workflows/renovate.yml"), "utf8"));
    const step = workflow.jobs.renovate.steps.find((s) => s.env?.RENOVATE_ALLOWED_COMMANDS);
    const allowed = JSON.parse(step.env.RENOVATE_ALLOWED_COMMANDS).map((p) => new RegExp(p));
    for (const { postUpgradeTasks } of withTasks) {
      const [first] = postUpgradeTasks.commands;
      expect(first).toBe("bun maintenance/updates/update-intermediate-packages.mjs");
      expect(allowed.some((p) => p.test(first))).toBe(true);
    }
  });

  test("reads Renovate's wait in seconds", () => {
    expect(releaseAgeSeconds("5 days")).toBe(432_000);
    expect(releaseAgeSeconds("1 week")).toBe(604_800);
    expect(releaseAgeSeconds("3 hours")).toBe(10_800);
    expect(() => releaseAgeSeconds("soon")).toThrow("minimumReleaseAge");
  });

  test("names each package that every workspace lists at an exact version, once", () => {
    const lock = `{
      "lockfileVersion": 1,
      "workspaces": {
        "": { "name": "root", "devDependencies": { "lucide-react": "1.84.0", "@den-ai/muxa": "1.0.0" } },
        "apps/web": { "name": "web", "dependencies": { "lucide-react": "1.84.0", "next-themes": "^0.4.6", "react": "19.3.1" }, "peerDependencies": { "react": "*" } },
        "apps/mobile": { "name": "mobile", "dependencies": { "expo": "~57.0.28", "zod": "4.1.0 || 5.0.0", "vite": "8.0.0-beta.1" } },
      },
      "packages": { "shell-quote": ["shell-quote@1.9.0", "", {}, ""] },
    }`;
    expect(packagesPinnedExactly(lock)).toEqual(["@den-ai/muxa", "lucide-react", "vite"]);
  });

  test("names each package the wait blocked, so a listed package that needs a newer one still installs", () => {
    const output = `Resolved, downloaded and extracted [439]
error: No version matching "^0.161.0" found for specifier "@oxc-project/types" (blocked by minimum-release-age: 432000 seconds)
error: @oxc-project/types@^0.161.0 failed to resolve
error: No version matching "1.2.0" found for specifier "tar" (blocked by minimum-release-age: 432000 seconds)
error: lucide-react@1.84.0 failed to resolve`;
    expect(blockedPackages(output)).toEqual(["@oxc-project/types", "tar"]);
    expect(blockedPackages("error: GET https://registry.npmjs.org/x - 404")).toEqual([]);
  });
});

// A stand-in for `bun install`: it logs its folder and arguments, fails while a lockfile is there or a package of FAKE_BLOCKED is not out of the wait, and otherwise writes a new bun.lock.
const fakeBun = `#!/bin/sh
echo "$PWD $*" >> "$FAKE_BUN_LOG"
[ -e bun.lock ] && { echo "the old bun.lock is still there"; exit 1; }
[ -n "$FAKE_BUN_FAILS" ] && { echo "$FAKE_BUN_FAILS" >&2; exit 1; }
for name in $FAKE_BLOCKED; do
  case "$*" in
    *"$name"*) ;;
    *) echo "error: No version matching \\"^1.0.0\\" found for specifier \\"$name\\" (blocked by minimum-release-age: 432000 seconds)" >&2; exit 1 ;;
  esac
done
echo new > bun.lock
`;

const oldLock = `{
  "lockfileVersion": 1,
  "workspaces": {
    "": { "name": "acme-com", "devDependencies": { "left-pad": "1.3.0" } },
  },
  "packages": {
    "left-pad": ["left-pad@1.3.0", "", {}, "sha512-x"],
  },
}
`;

function run({ files, lock = oldLock, from = ".", bun = fakeBun, env = {} }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "update-intermediate-packages-test-")));
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  write("renovate.json", JSON.stringify({ minimumReleaseAge: "5 days" }));
  write("bun.log", "");
  for (const path of files) write(path, lock);
  mkdirSync(join(dir, from), { recursive: true });
  mkdirSync(join(dir, "bin"));
  if (bun) {
    write("bin/bun", bun);
    chmodSync(join(dir, "bin/bun"), 0o755);
  }
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "update-intermediate-packages.mjs")],
    {
      cwd: join(dir, from),
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}:/usr/bin:/bin`,
        FAKE_BUN_LOG: join(dir, "bun.log"),
        ...env,
      },
    },
  );
  return {
    status,
    output: (stdout + stderr).replaceAll(dir, "<project>"),
    installs: readFileSync(join(dir, "bun.log"), "utf8")
      .replaceAll(dir, "<project>")
      .split("\n")
      .filter(Boolean),
    locks: files.map((path) => readFileSync(join(dir, path), "utf8")),
  };
}

const install = (folder, excludes = "left-pad") =>
  `${folder} install --ignore-scripts --minimum-release-age=432000 --minimum-release-age-excludes=${excludes}`;

describe("update-intermediate-packages, run on a project", () => {
  // A Renovate rule can run its tasks from a package's folder.
  test("resolves bun.lock and .github/bun.lock again from nothing, with Renovate's wait on every package no package.json lists, also when started from a workspace", () => {
    expect(run({ files: ["bun.lock", ".github/bun.lock"], from: "packages/api" })).toEqual({
      status: 0,
      output: "",
      installs: [install("<project>"), install("<project>/.github")],
      locks: ["new\n", "new\n"],
    });
  });

  test("keeps the wait on a listed package with a range, because bun picks its version", () => {
    const lock = oldLock.replace(
      '"left-pad": "1.3.0" }',
      '"left-pad": "1.3.0", "next-themes": "^0.4.6" }',
    );
    expect(run({ files: ["bun.lock"], lock }).installs).toEqual([install("<project>")]);
  });

  test("lets a package in younger than the wait when a listed package needs it, and says so", () => {
    const result = run({ files: ["bun.lock"], env: { FAKE_BLOCKED: "tar shell-quote" } });
    expect(result.status).toBe(0);
    expect(result.installs).toEqual([
      install("<project>"),
      install("<project>", "left-pad,tar"),
      install("<project>", "left-pad,tar,shell-quote"),
    ]);
    expect(result.output).toContain("<project>/bun.lock: tar gets in younger than the wait");
    expect(result.locks).toEqual(["new\n"]);
  });

  test("fails, with bun's message, and puts bun.lock back when the install fails", () => {
    const message = "error: GET https://registry.npmjs.org/left-pad - 404";
    const result = run({ files: ["bun.lock"], env: { FAKE_BUN_FAILS: message } });
    expect(result.status).toBe(1);
    expect(result.output).toContain(message);
    expect(result.installs).toHaveLength(1);
    expect(result.locks).toEqual([oldLock]);
  });

  test("fails, with the reason, and puts bun.lock back when bun does not start", () => {
    const result = run({ files: ["bun.lock"], bun: null });
    expect(result.status).toBe(1);
    expect(result.output).toContain("spawnSync bun ENOENT");
    expect(result.locks).toEqual([oldLock]);
  });

  test("fails, naming the folder, when started outside a project", () => {
    const result = run({ files: [] });
    expect(result).toMatchObject({ status: 1, installs: [] });
    expect(result.output).toContain("<project> is in no project");
  });
});

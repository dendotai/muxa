import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { runProgram, writeProgram } from "../tests/programs.mjs";

const HOOK = join(
  import.meta.dirname,
  "../../.claude/hooks/block-pr-until-title-passes-commitlint.mjs",
);

const run = (command, env = {}) =>
  runProgram(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_input: { command } }),
    env: { ...process.env, ...env },
  });

/** A directory for `PATH` with one program that a test replaces. */
function replaceProgram(name, script) {
  const bin = mkdtempSync(join(tmpdir(), "title-hook-"));
  writeProgram(join(bin, name), `#!/bin/sh\n${script}\n`);
  return { PATH: `${bin}:${process.env.PATH}` };
}

const BLOCKED = { status: 2, stderr: expect.stringContaining("commitlint refuses this PR title") };
const PASSED = { status: 0, stderr: "" };
const titleOfLength = (length) => `feat: ${"a".repeat(length - 6)}`;

describe.concurrent("the title hook, on the title", () => {
  test("lets a title of 92 characters through, and blocks one of 93 with commitlint's message", async () => {
    expect(await run(`gh pr create --title "${titleOfLength(92)}"`)).toMatchObject(PASSED);
    const { status, stderr } = await run(`gh pr create --title "${titleOfLength(93)}"`);
    expect(status).toBe(2);
    expect(stderr).toContain("at most 92 characters");
    expect(stderr).toContain(
      "header must not be longer than 100 characters, current length is 101",
    );
  });

  test("names the missing prefix", async () => {
    expect((await run("gh pr create --title 'Add the thing'")).stderr).toContain(
      "type may not be empty",
    );
  });

  test.each(["Release TBD", "Release v1.4.2"])(
    "lets a release PR's `%s` through",
    async (title) => {
      expect(await run(`gh pr edit 12 --title "${title}"`)).toMatchObject(PASSED);
    },
  );

  test("lets the call through when commitlint itself breaks", async () => {
    const command = "gh pr create --title 'Add the thing'";
    expect(await run(command, replaceProgram("bunx", "exit 1"))).toMatchObject(PASSED);
    expect(await run(command, { PATH: "/nowhere" })).toMatchObject(PASSED);
  });
});

describe.concurrent("the title hook, on the command", () => {
  // Refuses each title but a `feat:` one, because the real commitlint takes most of the time of a case and these cases are about the command.
  const commitlint = replaceProgram("bunx", 'case "$(cat)" in feat:*) ;; *) echo ✖ ;; esac');

  test.each([
    "gh pr create --title x",
    "gh pr create --title=x --fill",
    "gh pr create -t x",
    "gh pr create -t=x",
    "gh pr create -tx",
    "gh pr edit 12 --title x",
    "gh pr create --title 'feat: a good one' --title x",
    "/opt/homebrew/bin/gh pr create --title x",
    "cd apps/web && gh pr create --title x",
    "cd x; gh pr create --title x; echo done",
    "git push & gh pr create --title x | cat",
    "GH_TOKEN=$TOKEN gh pr create --title x",
    "env X=1 gh pr create --title x",
    "if true; then gh pr create --title x; fi",
    "(gh pr create --title x)",
    "( cd apps/web && gh pr create --title x ) && echo done",
    'url=$(gh pr create --title x --body "$(cat body.md)")',
    'echo "opened $(gh pr create --title x)"',
    "url=`gh pr create --title x`",
    "gh pr create \\\n  --body-file b.md \\\n  --title x",
    "# opens the PR\ngh pr create --title x",
    `gh pr create --body "$(cat <<'EOF'\nA line (with "quotes") and an apostrophe's end.\nEOF\n)" --title x`,
    "cat <<-EOF > body.md\n\tA body.\n\tEOF\ngh pr create --title x",
    'gh pr create --title "x \\"y\\" \\$1"',
    "gh pr create --title x\\ y",
    "gh pr create --body-file - --title x <<< 'a body'",
    "gh pr create --title 'x",
    'gh pr create --title "x',
    "gh pr create --title x\\",
  ])("checks `%s`", async (command) => {
    expect(await run(command, commitlint)).toMatchObject(BLOCKED);
  });

  test.each([
    "",
    "X=1",
    "git status",
    "gh",
    "gh pr view 66 --json title",
    "gh pr create",
    "gh pr create --fill",
    "gh pr create --title",
    'gh issue create --title "Check: the PR title before \\`gh pr create\\`"',
    "gh issue create --title 'Check: the PR title before gh pr create --title x'",
    'grep -n "gh pr create --title x" file',
    "echo gh pr create --title x",
    "# gh pr create --title x",
    "git status # gh pr create --title x",
    "cat <<EOF\ngh pr create --title x\nEOF",
    "cat <<'EOF' > notes.md\ngh pr create --title x\nEOF",
    "cat <<EOF\ngh pr create --title x",
    'gh pr create --title "$TITLE"',
    "gh pr create --title $TITLE",
    'gh pr create --title "$(git log -1 --format=%s)"',
    "$GH pr create --title x",
  ])("lets `%s` through", async (command) => {
    expect(await run(command, commitlint)).toMatchObject(PASSED);
  });

  test("checks a repo of the same owner, and leaves another owner's alone", async () => {
    const git = replaceProgram("git", "echo git@github.com:ada/project.git");
    const env = { PATH: `${git.PATH}:${commitlint.PATH}` };
    for (const command of [
      "gh -R ada/other pr create --title x",
      "gh --repo ada/other pr create --title x",
      "gh --repo=ada/other pr create --title x",
      "gh pr create -R https://github.com/ada/other --title x",
    ]) {
      expect(await run(command, env), command).toMatchObject(BLOCKED);
    }
    expect(await run("gh pr create -R grace/tool --title x", env)).toMatchObject(PASSED);
  });
});

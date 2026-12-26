// Claude Code `PreToolUse` hook (.claude/settings.json): blocks a `gh pr create` or `gh pr edit` whose title fails commitlint. A squash merge writes the title with ` (#<number>)` after it as the commit on `dev`, and the `commits` workflow lints that line; the `commit-msg` hook never sees a title typed into `gh`. When the hook itself breaks, the call goes through, and the workflow still reads the title.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
// Four digits for every PR, so the hook asks GitHub nothing.
const NUMBER = " (#9999)";

/** Splits a shell command into its simple commands, those inside `( )`, `$( )` and backticks too, each a list of words. A word that the shell builds (`$TITLE`, `$(…)`) is `null`, because only the shell knows its value. Comments and the text of a heredoc are no commands. */
function simpleCommands(source) {
  const commands = [];
  let i = 0;

  // Reads up to `end`, the character that closes this level, or to the end of the text.
  function readLevel(end) {
    let words = [];
    let word;
    let built = false;
    let heredocs = [];
    const add = (text) => {
      word = (word ?? "") + text;
    };
    const endWord = () => {
      // `X=$Y` before a command still reads as an assignment.
      const known = !built || /^[A-Za-z_]\w*=/.test(word);
      if (word !== undefined) words.push(known ? word : null);
      word = undefined;
      built = false;
    };
    const endCommand = () => {
      endWord();
      if (words.length > 0) commands.push(words);
      words = [];
    };
    // `$(…)` or a backtick at `i`: its commands are read, and its value is unknown.
    const substitution = () => {
      const close = source[i] === "`" ? "`" : ")";
      i += close === ")" ? 2 : 1;
      readLevel(close);
      add("");
      built = true;
    };
    const startsSubstitution = () => source[i] === "`" || source.startsWith("$(", i);

    while (i < source.length) {
      const c = source[i];
      if (c === end) {
        i++;
        break;
      }
      if (startsSubstitution()) {
        substitution();
      } else if (c === "'") {
        const close = source.indexOf("'", i + 1);
        const stop = close === -1 ? source.length : close;
        add(source.slice(i + 1, stop));
        i = stop + 1;
      } else if (c === '"') {
        add("");
        i++;
        while (i < source.length && source[i] !== '"') {
          if (startsSubstitution()) {
            substitution();
          } else if (source[i] === "\\" && '$`"\\'.includes(source[i + 1])) {
            add(source[i + 1]);
            i += 2;
          } else {
            if (source[i] === "$") built = true;
            add(source[i++]);
          }
        }
        i++;
      } else if (c === "\\") {
        // A backslash before a line's end joins the two lines.
        if (source[i + 1] !== "\n") add(source[i + 1] ?? "");
        i += 2;
      } else if (c === "#" && word === undefined) {
        while (i < source.length && source[i] !== "\n") i++;
      } else if (source.startsWith("<<<", i)) {
        endWord();
        i += 3;
      } else if (source.startsWith("<<", i)) {
        endWord();
        const [text, tabs, , delimiter] = source
          .slice(i)
          .match(/^<<(-?)[ \t]*(['"\\]?)([^\s'";&|()<>]*)\2?/);
        heredocs.push({ delimiter, tabs: tabs === "-" });
        i += text.length;
      } else if (c === "\n") {
        endCommand();
        i++;
        for (const { delimiter, tabs } of heredocs) {
          while (i < source.length) {
            const lineEnd = source.indexOf("\n", i);
            const stop = lineEnd === -1 ? source.length : lineEnd;
            const line = source.slice(i, stop);
            i = stop + 1;
            if ((tabs ? line.replace(/^\t+/, "") : line) === delimiter) break;
          }
        }
        heredocs = [];
      } else if (c === " " || c === "\t") {
        endWord();
        i++;
      } else if (c === "(") {
        endCommand();
        i++;
        readLevel(")");
      } else if (";&|)".includes(c)) {
        endCommand();
        i++;
      } else {
        if (c === "$") built = true;
        add(c);
        i++;
      }
    }
    endCommand();
  }

  readLevel();
  return commands;
}

// Words that can stand before a command's own name.
const BEFORE_A_COMMAND = new Set(
  "if then elif else while until do ! { env command time exec".split(" "),
);
const FLAGS = { "--title": "title", "-t": "title", "--repo": "repo", "-R": "repo" };

/** The `title` and the `repo` that a `gh pr create` or `gh pr edit` names; nothing for any other command. */
function pullRequestFlags(words) {
  const start = words.findIndex(
    (word) => word === null || !(BEFORE_A_COMMAND.has(word) || /^[A-Za-z_]\w*=/.test(word)),
  );
  const [program, ...rest] = words.slice(start);
  if (!/(^|\/)gh$/.test(program ?? "")) return {};
  const names = [];
  const found = {};
  while (rest.length > 0) {
    const word = rest.shift();
    // `--title x`, `--title=x`, `-t x`, `-t=x` and `-tx`.
    const [, flag, value] = word?.match(/^(--title(?==|$)|--repo(?==|$)|-t|-R)=?(.*)$/s) ?? [];
    if (!flag) names.push(word);
    // gh takes the last value of a flag given twice.
    else found[FLAGS[flag]] = word === flag ? rest.shift() : value;
  }
  return names[0] === "pr" && ["create", "edit"].includes(names[1]) ? found : {};
}

const ownerOf = (repo) => repo.trim().split(/[/:]/).at(-2);

/** Another owner's repo has title rules of its own. */
function isAnotherOwners(repo) {
  if (!repo) return false;
  const origin = spawnSync("git", ["remote", "get-url", "origin"], { cwd: ROOT, encoding: "utf8" });
  return ownerOf(repo) !== ownerOf(origin.stdout);
}

const { tool_input } = JSON.parse(readFileSync(0, "utf8"));
const faults = [];
for (const { title, repo } of simpleCommands(tool_input.command).map(pullRequestFlags)) {
  // A release PR is no squash merge, and nothing lints its title (RELEASING.md).
  if (!title || /^Release (TBD|v\d)/.test(title) || isAnotherOwners(repo)) continue;
  const { stdout } = spawnSync("bunx", ["--no-install", "commitlint"], {
    cwd: ROOT,
    input: `${title}${NUMBER}`,
    encoding: "utf8",
  });
  // With no such mark, commitlint did not run.
  if (stdout?.includes("✖")) faults.push(stdout.trim());
}
if (faults.length > 0) {
  console.error(
    `commitlint refuses this PR title. The squash merge writes it on \`dev\` with the PR's number after it, which the hook counts as \`${NUMBER}\`, so a title has at most ${100 - NUMBER.length} characters. Fix the title and run the command again:\n${faults.join("\n")}`,
  );
  process.exit(2);
}

# Git hooks

The fast checks run before a commit or a push leaves the machine: `commit-msg` runs `commitlint`, `pre-commit` runs `lint` and `format`, and `pre-push` runs `typecheck` and `test`.

[`.githooks/`](../../.githooks) holds one file per git hook, named as git names it; the directory stays at the root, where `core.hooksPath` points git. The root `prepare` script runs [`install.mjs`](install.mjs) on every `bun install`, and the file sets that path. It does nothing in CI (`CI` set to anything but `false`), because CI runs each check as its own step and a release push there would run `pre-push`. It does nothing in a directory with no `.git` of its own either: `git config` would fail the install there, or set the hooks of an outer repo that holds this one as a copy.

Each hook file is a fixed header and one call of the root script named after it (`githook:pre-commit` for `.githooks/pre-commit`), and `pre-push` also decides whether that call is needed (below), so what a hook runs is set in [`package.json`](../../package.json). `githooks.test.mjs` fails when a file lacks the header, cannot run, or has no script.

A push whose new commits change only `.md` files runs none of the `pre-push` checks, because CI runs them on the PR.

A computer can send the `pre-push` checks to another one: `git config --global checks.runner <path>` names a program, and the hook calls it with a time limit in seconds and the command. Its failure stops the push. With a file that is not committed, the checks run on this computer.

A push skips the `pre-push` checks when exactly this code already passed them. The hook keeps the code that passed in `passed-pre-push` in the clone's git directory (`git rev-parse --git-common-dir`): one line per code, the output of `git rev-parse "HEAD^{tree}"`, which names the content of the files, so a new commit message keeps the pass and one changed line ends it. The hook adds the line after a green run, and so can any tool that ran `bun run githook:pre-push` on the same commit somewhere else, for example on a faster machine. It neither skips nor adds a line while `git status` shows a file, or when the push sends another commit than the one checked out, because the checks read the files on disk. The file is never committed, and CI runs every check on the PR. To run the checks again on code that passed, run `bun run githook:pre-push`.

A hook runs only a check that takes seconds, because it stops every commit or push for that long. The build stays in CI. A new fast check goes into the `githook:*` script of the hook it fits; a check at another moment gets a new file with the same header and a new `githook:*` script.

A PR title passes through no git hook, so the Claude Code hook [`.claude/hooks/block-pr-until-title-passes-commitlint.mjs`](../../.claude/hooks/block-pr-until-title-passes-commitlint.mjs) lints it: it stops a `gh pr create` or `gh pr edit` whose title fails `commitlint`, before GitHub gets it. It counts the PR's number as four digits, so a title has at most 92 characters. It does not check a title that the shell builds (`"$TITLE"`), `--fill`, a release PR's title, or a PR in another owner's repo; the `commits` workflow does that for this repo. `block-pr-until-title-passes-commitlint.test.mjs` holds the commands it stops and the ones it leaves alone.

Never pass `--no-verify`: fix what the hook reports (`bun run check:fix` fixes most lint and format errors). A fresh clone has no hook until its first `bun install`. `pre-commit` and `pre-push` check the files on disk, not the staged or pushed content; CI checks the commits.

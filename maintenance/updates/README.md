# Updates

Every version pin in the project gets an update job or a reason why it has none. A version pin is any place that picks a version of something from outside the repo: an exact version, a range, a major only (`@v6`), `latest`, or copied content with no version string.

## How updates run

Renovate opens the update PRs. [`.github/workflows/renovate.yml`](../../.github/workflows/renovate.yml) runs it every Monday at 03:17 UTC, and **Run workflow** on the workflow's page in the Actions tab starts a run at any time. A tick of the checkbox "If you want to rebase/retry this PR, check this box" in an update PR's description starts a run too (the `pull_request_target` trigger on `edited`); every other edit of the description starts a run that the job's `if` skips, which shows as a `renovate` check with the result `skipping` on the PR. It runs as the project's own GitHub App: a PR opened with `GITHUB_TOKEN` starts no workflow, so its checks would never run. A failed run is read at Renovate's debug level with **Re-run jobs** → **Enable debug logging** on the run's page, because the log at the default level does not name a failed lock file update or post-upgrade command.

The workflow starts Renovate through `maintenance/updates/run-renovate.mjs`, because Renovate itself ends green when it could not update a PR. The script reads Renovate's report (`reportType: file`) and ends red when a branch in it has the result `error`, or when Renovate stopped before any PR, such as on an invalid `renovate.json` (`exitCodeForErrors`). Renovate's warnings do not turn a run red, because most good runs have some.

Each update PR runs every check in `.github/workflows/lint.yml` and `test.yml` on the new version: typecheck, lint, format, the tests, and the build of every workspace, the docs app included. Nothing merges unattended.

[`renovate.json`](../../renovate.json) holds the rules:

- Every dependency stays at an exact version (`:pinAllExceptPeerDependencies`), so what runs is what the PR tested.
- Every `uses:` keeps its full commit SHA, and Renovate updates the SHA and the `# vX.Y.Z` comment together.
- Every update, majors included, arrives in one PR a week (`group:all`), so a week's updates take one check run and one merge. Separate PRs all change `package.json`, `bun.lock` or a workflow, so the merge of one puts the others in conflict, and each PR after the first runs its checks two times. A major that needs a code change holds back the other updates until its fix is in the PR ("An update PR with hand commits" below).
- Renovate proposes a version only once it is 5 days old (`minimumReleaseAge`), so malware scanners get time to flag a bad release and npm's 72-hour unpublish window has closed. A `[SECURITY]` update skips the wait, because Renovate's `vulnerabilityAlerts` defaults set `minimumReleaseAge` to null. Own packages (`@den-ai/**`) skip it too: they publish from their own CI through npm trusted publishing, so a stolen npm token cannot publish them.
- Renovate keeps no Dependency Dashboard issue (`dependencyDashboard` off).
- An update PR's description holds the table of updates, Renovate's warnings and notes, the rebase/retry checkbox, and the release notes, in that order (`prBodyTemplate`). The checkbox comes before the release notes, because Renovate cuts a description at 50,000 characters, and a cut inside a code block of the release notes leaves the box unreachable. Renovate's configuration section and footer are left out, because they say the same in every PR.
- Intermediate packages: every update PR runs `maintenance/updates/update-intermediate-packages.mjs`, which deletes `bun.lock` and `.github/bun.lock` and resolves each again with `bun install --ignore-scripts`, so every intermediate package (one no `package.json` lists) moves to the newest version its parents' ranges allow, and each `package.json` stays as it is. Renovate moves only the packages a `package.json` lists, so without it a security fix for an intermediate package never arrives, and its Dependabot alert stays open. An intermediate package waits as long as `minimumReleaseAge` (bun's `--minimum-release-age`), except for a security fix: after the install the script runs `bun audit fix`, which reads the advisories from the npm registry with no token and moves each package with a hole to the lowest version without it that every parent's range allows, also a version that is younger than the wait. Everything else keeps its wait, and the log names each such fix. `bun audit fix` also moves an exact version in a `package.json`; the script puts that back, because a `[SECURITY]` update brings it. The run fails when the registry gives no list of advisories. A package that every `package.json` lists at an exact version skips bun's wait, because Renovate already applied it. A listed range keeps the wait, because bun picks its version. A package a listed parent needs in a younger version gets in too, because bun otherwise fails the install. Renovate's `lockFileMaintenance` does the same in a PR of its own, which `group:all` cannot hold. A rule's `postUpgradeTasks` replace an earlier rule's for its packages, so each rule with tasks of its own runs this script first too, and its own scripts read the new `bun.lock`. A fix that only an intermediate package needs arrives without the wait for Monday when an update PR is made again with **Run workflow**, or, with no update PR, from `bun maintenance/updates/update-intermediate-packages.mjs` in a PR of its own.
- Renovate runs only in a workflow, so it sits in `.github/package.json` with its own `.github/bun.lock`, outside the workspaces: each job that runs it runs `bun install --frozen-lockfile --cwd .github` and the tool from `.github/node_modules/.bin`. Renovate's `bun` manager bumps it with no rule of its own.
- Bun's version is `packageManager` in the root `package.json`. `oven-sh/setup-bun` reads it in every workflow, and Renovate bumps it like a dependency.
- Node's version is `.node-version`. `actions/setup-node` reads it in every workflow, and Renovate bumps it.
- The `test` job in `test.yml` runs as a matrix over its runners and over two Node versions: the newest release of the oldest major that `engines.node` accepts, and `.node-version`. The `github-actions` manager reads a version only from a literal `runs-on:` or `node-version:`, so two regex rules read the matrix lists.
- A rule keeps the matrix's oldest Node on its major (`allowedVersions: "<23"`), so the run keeps testing what `engines.node` promises. A release that raises `engines.node` moves that line and that rule together.
- Every update PR that bumps `wrangler` or `@cloudflare/vite-plugin` runs `bun maintenance/updates/compatibility-date.mjs apps/docs/wrangler.jsonc`, which writes the date of the `workerd` version in `bun.lock` into `compatibility_date` in that file (`1.20260625.1` → `2026-06-25`). Local `wrangler` falls back to the newest date its runtime supports, so this keeps prod on the date the PR's checks ran. A hand bump of either package that leaves the date behind is fixed by the next update PR. Renovate runs only the commands that `RENOVATE_ALLOWED_COMMANDS` in `.github/workflows/renovate.yml` matches, so a new task command adds its pattern there.
- Every update PR that bumps `@biomejs/biome` runs `bun install`, then `bunx biome check --write --linter-enabled=false .` with the new Biome, and Renovate commits each file it changes. A Biome release can format or sort the same code another way, and no code passes `lint` under both versions, so the new form has to come in the PR that bumps Biome. A new lint rule that reports at error level still fails the PR, because its fix is a code decision; it gets a commit by hand ("An update PR with hand commits" below).
- `semantic-release` runs through `npx`, outside `package.json`, so a rule finds `semantic-release@<version>` in the workflows and bumps every line together. The `semantic-release-dry-run` job in `test.yml` runs that version with `--dry-run` on each PR, so a version that cannot load the release config fails its update PR, not the next release.
- lychee comes as its author's prebuilt binary from its GitHub release, outside any package manager, so a rule reads `LYCHEE_VERSION` in `e2e.yml` and bumps it from the `lychee-v<version>` release tags. The bump changes `e2e.yml`, so its update PR runs the `links` job on the new version.
- Command-line tools in `tools.toml` (`maintenance/tools/README.md`): one regex rule reads `repo` and `version` from every table, with the `github-releases` datasource.

## A version another package does not allow

A package can name the versions of another package it works with (`peerDependencies`), and `bun install` puts a version outside that range beside it with exit code 0 and no warning. So after Renovate made its PRs, `maintenance/updates/run-renovate.mjs` compares each listed package in a PR's `bun.lock` with the ranges the other listed packages allow, and runs Renovate again for each pair that does not fit:

- The next run allows only the versions in that range (`allowedVersions` in `RENOVATE_PACKAGE_RULES`), so the PR takes the newest version that fits. When no version fits, the package that asks for the range stays on its version of the base branch.
- `RENOVATE_CHECKED_BRANCHES` makes Renovate build the PR again. Without it, an update that drops out of Renovate's list stays in the open PR.
- One comment on the PR names each held package, its version, the version it did not take, and the package that does not allow it. Every run tries the update again and changes that comment, or deletes it when nothing is held back.
- After three more runs the job ends red, and the comment names the pair that is left.
- A PR with commits by hand and a `[SECURITY]` PR get only the comment. A new build would throw away the commits, and a security fix that does not fit is a person's decision.
- A pair that does not fit on the base branch already stays as it is, and the comment names it.

No rule names a package or a version, so a pair that starts to fit needs no edit.

## The weekly PR across runs

The weekly PR keeps its branch (`renovate/all`), so each later run updates that branch and the same PR. A run with no update left closes the PR, adds `- autoclosed` to its title, and deletes the branch.

## An update PR in conflict

Tick the checkbox "If you want to rebase/retry this PR, check this box" in the PR's description. The tick starts the Renovate workflow, which makes the PR's commit again from the PR's base branch, and the PR's checks run on the new commit. Renovate empties the checkbox after its run.

## An update PR with hand commits

An update that needs a code change gets the fix as commits by hand in the PR's own branch, and the PR merges with them. Renovate stops updating a branch that has a commit by hand ([Renovate's docs](https://docs.renovatebot.com/updating-rebasing/)), so later runs leave the PR as it is until it merges.

- Never tick the checkbox on such a PR: the tick makes Renovate make its commit again and throws the hand commits away.
- A conflict there is cleared by merging the PR's base branch into the PR's branch by hand.
- A new Biome version can bring a lint rule that fails the PR. The fix goes into that same PR: change the code, or mute the line with a reason (`checks/README.md`, "A false alarm"). A rule nobody wants is turned off once in `biome.json`.
- A run that finds no update left for such a branch adds `- abandoned` to the PR's title and leaves the PR open; merge it or close it by hand.

## The GitHub App

Renovate runs as a GitHub App, which the repository reads from the `RENOVATE_CLIENT_ID` variable and the `RENOVATE_PRIVATE_KEY` secret. The app needs these repository permissions:

- Read and write: Checks, Commit statuses, Contents, Issues, Pull requests, Workflows.
- Read: Administration, Dependabot alerts, Metadata.

Each workflow job that makes a token of the app lists the permissions it needs as `permission-<name>` inputs, so a permission added here reaches a job only when its list has it too.

## Declining an update

Renovate keeps no record of the updates it proposed: each run proposes the newest version of every package that is behind.

- **Decline an update with a rule in `renovate.json`** that skips its version (`"matchPackageNames": ["<name>"], "allowedVersions": "!/^1\\.2\\.3$/"`), then tick the checkbox in the weekly PR, so the PR is made again without it; a PR with hand commits reverts the package in its branch by hand instead. Delete the rule once a newer release passes.
- **Closing the weekly PR declines nothing:** the next run opens it again with the same title.

## `bun.lock` is never edited by hand

Deleting a line of `bun.lock` makes Bun ignore the whole file and resolve every package again, so a change meant for one package moves all of them. Bun changes the file: `bun add --exact <name>@<version>`, `bun remove <name>`, or `bun install` after an edit of a `package.json`.

## Exact pins

Every `dependencies` and `devDependencies` entry is an exact version. `@den-ai/muxa` ships one runtime dependency, `@dekit/cli`, and bundles the rest ([docs/agents/implementation.md](../../docs/agents/implementation.md#dependencies)), so an exact version forces no copy of a bundled package on its users, and the exact `@dekit/cli` gives them the dekit version that muxa's tests ran on.

## Version pins with no update job

- `gh`: it comes with the runner image, which `runs-on: ubuntu-26.04` pins.
- `cloudflare/wrangler-action` in `deploy-docs.yml` names no `wranglerVersion`: it runs the `wrangler` that `bun install` put in place, which `apps/docs/package.json` pins.
- The `$schema` URLs in `apps/docs/wrangler.jsonc` and `renovate.json`: editor hints, always the newest on purpose.
- `engines.node` in `packages/muxa/package.json`: the oldest Node version muxa supports, which a release changes on purpose.
- `docs/agents/` and the "Agent skills" section of `CLAUDE.md`: settings for skills installed outside the repo.
- The `package.json` files under `packages/muxa/tests/fixtures/`: test data with no dependencies, which Renovate skips (`config:recommended` ignores `**/tests/**`).

## A new version pin

A change that adds a kind Renovate does not find on its own adds a rule to `renovate.json` in the same commit, or adds its reason here. The rule for a line a `customManagers` rule reads is in the "Version pins" section of `CLAUDE.md`.

## Security advisories

A security advisory for a pinned version reaches the project as an update PR or an issue, never only as a notification or an email, because those have no owner and no reminder.

- **GitHub's Dependabot alerts:** GitHub's own parser reads `package.json` and workflows, not `bun.lock`, and raises no alert for an action pinned to a commit SHA. So on each push to `dev`, [`.github/workflows/dependency-submission.yml`](../../.github/workflows/dependency-submission.yml) sends every pin in Renovate's report, plus every package in each `bun.lock`, `.github/bun.lock` included, to the dependency graph as a snapshot (`maintenance/updates/build-dependency-snapshot.mjs`). Only installed versions go in: a range in a `package.json` (a peer, a package published to npm) goes in at the version that the nearest `bun.lock` installs for it, and a range that installs nothing is left out, because GitHub raises an alert for a range when any version in it has a hole. lychee and zizmor go in as the Rust crates of the same version. An action goes in at the version in its `# vX.Y.Z` comment. An npm package goes in as `runtime` when a path from a workspace's `dependencies`, `optionalDependencies` or `peerDependencies` reaches it in `bun.lock` (an optional peer does not count), and as `development` otherwise, so an alert says whether the app itself loads the package. A package that only builds the app therefore stands in `devDependencies`. A new snapshot replaces the last one, so a removed or bumped pin closes its alert. A pin kind the script has no package URL for fails the job, so no pin drops out unseen.
- **The signal:** the weekly Renovate run reads the repo's alerts and opens a `[SECURITY]` update PR (`vulnerabilityAlerts`, on by default).
- **A dependency's own advisory list:** GitHub raises an alert only for an advisory it has reviewed, so the scheduled `dependency-submission` run reads the lists in "Advisory lists read weekly", up to 7 days after an advisory is published.

### One-time repository setup for advisories

- Turn on the dependency graph and Dependabot alerts in the repository's settings, because the submission API refuses a snapshot while they are off.
- Create the labels the advisory issues take, when the repository lacks them: `gh label create p0 --description "Critical"`, `gh label create p1 --description "High"`, and `gh label create bug`.

## Version pins with no advisory source

These pins are left out of the snapshot, because GitHub keeps no advisories for them:

- **Runner images (`ubuntu-26.04`, `macos-26`) and the tools on them:** no advisory database lists a runner image.
- **Node (`.node-version`, `node-version` in the workflows):** Node publishes its security releases on nodejs.org, in no GitHub ecosystem.
- **A pin with no version of its own:** `node-version-file` goes in where its version is.

## Advisory lists read weekly

Each Monday, and on a run started with **Run workflow**, `dependency-submission` reads each list in `maintenance/updates/advisory-lists.json` (`maintenance/updates/check-advisory-lists.mjs`), takes each pinned version from Renovate's report, and opens one `bug` issue per advisory whose version range covers the pinned version, `p0` when critical and `p1` otherwise. It opens no second issue for an advisory that has one in any state, so a closed issue is the decision on that advisory. An entry names the dependency as Renovate's report does (`depName`) and the repository that publishes its advisories (`repo`, the same as `depName` when left out).

- **Bun (`packageManager` in `package.json`):** read from `repos/oven-sh/bun/security-advisories`. Bun publishes its advisories in its own repository, and GitHub's reviewed database holds none of them.

## The check on each push

Renovate skips a line its regex rule cannot match, and a file its ignore presets cover (`config:recommended` ignores `**/test/**`, `**/tests/**`, `**/__tests__/**`, `**/__fixtures__/**`, `**/examples/**`, `**/vendor/**` and `**/node_modules/**`), and reports no error. So on each push to `dev`, [`.github/workflows/dependency-submission.yml`](../../.github/workflows/dependency-submission.yml) runs Renovate in extract-only mode on the checkout, and `maintenance/updates/check-renovate.mjs` compares its report with the repo:

- Every regex finding against the places in `maintenance/updates/renovate-pins.json`, both ways and counted, so a file with two versions of one name has two lines in the list, and the loss of one of them shows.
- Every tracked `package.json` with dependencies, and every workflow with a `uses:` line or a versioned `runs-on:`, against the files the `bun` and `github-actions` managers found.

A pin Renovate found that the list lacks opens one PR that adds a line for each such pin (`maintenance/updates/open-pins-pr.mjs`, as the Renovate app), so the PR needs no edit before it merges; a pin an open PR already adds joins that PR. When a rule in `renovate.json` matches a line it should not, fix the rule, then close the PR.

A listed pin Renovate no longer finds, or a file a manager skipped, opens one issue, **Renovate missed an expected version pin**, labelled `needs-human`, or comments on it when it is already open, because the fix needs to know whether the change was meant. Fix the rule or the list, then close the issue.

A script that reads another tool's output (a report, a `--json` answer) fails with its own message on any other shape, and its tests include an empty and a partial answer, because the other tool can change its shape in any release.

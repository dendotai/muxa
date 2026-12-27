# Checks

Where and when each change is checked: before a commit or a push ([git hooks](githooks/README.md)), in the root scripts ([`lint`](lint/README.md)), in the [unit tests](tests/README.md), and in [CI](ci/README.md).

## A false alarm

A false alarm is excused on its line, with the tool's own comment that names the rule, and the reason beside it. A rule turns off for the whole repo only when it is false for every line, with the reason in the tool's config, because a rule that is off misses the real fault on every other line.

- Biome: `// biome-ignore lint/<group>/<rule>: <reason>` on the line above.
- zizmor: `# zizmor: ignore[<audit>] <reason>` at the end of the line ([lint/README.md](lint/README.md#workflow-files)).
- A warning in a unit test: `failOnWarnings([…])` of the project in the Vitest config ([tests/README.md](tests/README.md), "A warning in a test").
- A warning of the docs site's build: the option of Vite or Rolldown that the warning names, in `apps/docs/vite.config.ts`, with the reason in a comment above it. A limit (`chunkSizeWarningLimit`) stands just above today's size, so growth still warns.

## Where each check runs

A pull request that adds a check or moves one changes its row here; the files in the last column hold the reasons. A git hook takes a check that runs in seconds, and the pull request's CI takes the others. A push skips the checks that exactly this code already passed ([githooks/README.md](githooks/README.md)). Before a pull request, Claude runs the docs site's end-to-end tests that fit the change; no tool enforces it, and CI finds a forgotten one.

| Check                                                                      | Git hook     | PR into `dev`                  | PR into `main` | Set in                                                                                                              |
| -------------------------------------------------------------------------- | ------------ | ------------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `commitlint`                                                               | `commit-msg` | yes, the PR title too          | no             | `.githooks/commit-msg`, `.claude/hooks/block-pr-until-title-passes-commitlint.mjs`, `.github/workflows/commits.yml` |
| `lint` (zizmor on the workflow files included), `format`                   | `pre-commit` | yes                            | yes            | `.githooks/pre-commit`, `.github/workflows/lint.yml`                                                                |
| `typecheck`                                                                | `pre-push`   | yes                            | yes            | `.githooks/pre-push`, `.github/workflows/test.yml`                                                                  |
| Unit tests of 100% of the code, with no unexpected warning                 | `pre-push`   | yes                            | yes            | `.githooks/pre-push`, `.github/workflows/test.yml`                                                                  |
| Unit tests run no less code than before                                    | no           | yes, a note and `needs-human`  | the same       | `checks/tests/longer-exceptions.mjs`, `.github/workflows/test.yml`                                                  |
| The build with no warning, the packed package's install                    | no           | yes                            | yes            | `.github/workflows/test.yml`                                                                                        |
| semantic-release dry run                                                   | no           | yes                            | yes            | `.github/workflows/test.yml`                                                                                        |
| The docs site: HTTP, Chromium, the links                                   | no           | when a file it reads changes   | the same       | `.github/workflows/e2e.yml`                                                                                         |
| The docs site's build                                                      | no           | when a file it reads changes   | the same       | `.github/workflows/deploy-docs.yml`                                                                                 |
| The version pins, the advisory lists                                       | no           | no, after the merge and weekly | no             | `.github/workflows/dependency-submission.yml`, `maintenance/updates/`                                               |
| The release blockers: an open issue labelled `blocks-release` fails the PR | no           | no                             | yes            | `.github/workflows/release-blockers.yml`                                                                            |

No status check is required: a person reads the check list before each merge. The release and the docs deploy on a push to `main` run none of these checks again, except the packed package's install before a publish.

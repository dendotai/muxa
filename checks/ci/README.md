# CI

The workflows in [`.github/workflows/`](../../.github/workflows) run the checks in CI; the directory stays where GitHub reads it. Every job runs on GitHub's machines.

The checks run on pull requests only, because every change reaches `dev` and `main` through a pull request.

Each job sets up Node.js from `.node-version` and Bun from `packageManager` through the setup action (`.github/actions/setup/action.yml`). These jobs set them up themselves:

- `test` in `test.yml` runs on two Node versions.
- `release` in `release.yml` gives `setup-node` the npm registry.
- `renovate`, and `extract` in `dependency-submission.yml`, run on a Node version that Renovate accepts, whatever `.node-version` holds.
- `submit` in `dependency-submission.yml` needs no Node.

A check that finds something only a person can decide writes one Markdown file into `$RUNNER_TEMP/needs-human/`, and the next step of its job runs `needs-human.mjs` on that directory: it labels the PR `needs-human` and comments the files' text, once per text. The `unit-test-exceptions` job of `test.yml` does this when unit tests run less code ([`checks/tests/`](../tests/README.md)). A PR from a fork gets a read-only token, so the step skips it, and the note stays in the job's log.

`fail-on-build-warning.ts` is the Vite plugin that fails the docs site's build on a warning. The `build` job of `test.yml` turns it on with `FAIL_ON_BUILD_WARNING`; `deploy-docs.yml` does not, so a new warning stops a PR and never a deploy.

`test-jobs.test.mjs` fails when no job runs the root `test` script, when an e2e suite has no job in `e2e.yml`, when a `bun run` step names a script that does not exist, when a job has no time limit, or when the workflow of `commitlint`, `lint` or `test` has a path filter.

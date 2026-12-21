# CI

The workflows in [`.github/workflows/`](../../.github/workflows) run the checks in CI; the directory stays where GitHub reads it. Every job runs on GitHub's machines.

The checks run on pull requests only, because every change reaches `dev` and `main` through a pull request.

Each job sets up Node.js from `.node-version` and Bun from `packageManager` through the setup action (`.github/actions/setup/action.yml`). These jobs set them up themselves:

- `test` in `test.yml` runs on two Node versions.
- `release` in `release.yml` gives `setup-node` the npm registry.
- `renovate`, and `extract` in `dependency-submission.yml`, run on a Node version that Renovate accepts, whatever `.node-version` holds.
- `submit` in `dependency-submission.yml` needs no Node.

`test-jobs.test.mjs` fails when no job runs the root `test` script, when an e2e suite has no job in `e2e.yml`, when a `bun run` step names a script that does not exist, when a job has no time limit, or when the workflow of `commitlint`, `lint` or `test` has a path filter.

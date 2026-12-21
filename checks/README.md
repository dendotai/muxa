# Checks

Where and when each change is checked: before a commit or a push ([git hooks](githooks/README.md)), in the root scripts ([`lint`](lint/README.md)), and in [CI](ci/README.md).

A check about one subject lives in the directory of that subject: the check of the version pins is in `maintenance/updates/`.

## Where each check runs

A pull request that adds a check or moves one changes its row here; the files in the last column hold the reasons. A git hook takes a check that runs in seconds, and the pull request's CI takes the others.

| Check                                    | Git hook     | PR into `dev`                  | PR into `main` | Set in                                                                |
| ---------------------------------------- | ------------ | ------------------------------ | -------------- | --------------------------------------------------------------------- |
| `commitlint`                             | `commit-msg` | yes, the PR title too          | no             | `.githooks/commit-msg`, `.github/workflows/commits.yml`               |
| `lint`, `format`                         | `pre-commit` | yes                            | yes            | `.githooks/pre-commit`, `.github/workflows/lint.yml`                  |
| `typecheck`                              | `pre-push`   | yes                            | yes            | `.githooks/pre-push`, `.github/workflows/test.yml`                    |
| Tests                                    | `pre-push`   | yes                            | yes            | `.githooks/pre-push`, `.github/workflows/test.yml`                    |
| The build, the packed package's install  | no           | yes                            | yes            | `.github/workflows/test.yml`                                          |
| semantic-release dry run                 | no           | yes                            | yes            | `.github/workflows/test.yml`                                          |
| The docs site: HTTP, Chromium, the links | no           | when a file it reads changes   | the same       | `.github/workflows/e2e.yml`                                           |
| The docs site's build                    | no           | when a file it reads changes   | the same       | `.github/workflows/deploy-docs.yml`                                   |
| The version pins, the advisory lists     | no           | no, after the merge and weekly | no             | `.github/workflows/dependency-submission.yml`, `maintenance/updates/` |

No status check is required: a person reads the check list before each merge. The release and the docs deploy on a push to `main` run none of these checks again, except the packed package's install before a publish.

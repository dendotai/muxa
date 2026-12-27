# Releasing

A release is a `dev` → `main` pull request. Its merge makes a tag and a GitHub release, and the release workflow computes the version from the commit messages. The merge publishes `@den-ai/muxa` to npm when it changes the package. No release step runs on a laptop. The docs site deploys on its own ([apps/docs/README.md](apps/docs/README.md#hosting)).

## The flow

- Feature pull requests squash into `dev`, so each lands as one commit titled with the pull request title. The `commitlint` job in `.github/workflows/commits.yml` checks that each of their commits, and the title, has a conventional prefix (`feat:`, `fix:`, `chore:`, …), and so does the `commit-msg` git hook ([checks/githooks/README.md](checks/githooks/README.md)).
- Release only when `dev` holds a change users get, and no open issue has the label `blocks-release` ([docs/agents/triage-labels.md](docs/agents/triage-labels.md#the-label-blocks-release)): the `release-blockers` check of the release pull request is red while one is open.
- To release, open a **draft** pull request from `dev` into `main` titled `Release TBD`, with a `## What's Changed` list of the commits it brings.
- Read the docs against it: `README.md`, `description` in `packages/muxa/package.json`, the docs site's pages in `apps/docs/content/docs/`, and `docs/limitations.md`. Check them against the commits in `## What's Changed` and against the version the PR's `semantic-release-dry-run` job logs (`The next release version is 1.0.0`). The job runs on the merge of the pull request into its base, so only a pull request into `main` reaches the release tags and logs the right version; on a pull request into `dev` the job shows only that the release config loads. The same job logs whether the merge publishes to npm. Push each fix to `dev`, where it joins the pull request, then mark it ready.
- Merge it once its checks pass, with a **merge commit**. The release does not run the tests again, and `main` requires no green check. A squash merge turns the pull request title into the one commit semantic-release reads, and `Release TBD` carries no prefix.
- The push to `main` runs `.github/workflows/release.yml`. Its semantic-release step reads the commits since the last tag, pushes the new tag (`v1.4.2`) and writes the GitHub release with its notes.
- The `Publish to npm` step publishes the tag's version when the package changed since the previous tag ("How npm publishing works" below).
- The `Rename the merged release PR` step renames the merged pull request to `Release v1.4.2`.

`packages/muxa/package.json` stays at `0.0.0`: the release version lives in git tags, GitHub releases and npm, so no release commit lands on `main`. Never push a `v*` tag by hand.

## Which prefix raises which part

| Commits since the last tag                                       | Release             |
| ---------------------------------------------------------------- | ------------------- |
| a `fix:` or a `perf:`                                            | `v1.4.1` → `v1.4.2` |
| a `feat:`                                                        | `v1.4.2` → `v1.5.0` |
| a `!` after any type, or `BREAKING CHANGE:` in the body          | `v1.5.0` → `v2.0.0` |
| only `docs:`, `chore:`, `test:`, `refactor:`, `ci:`, `build:`, … | no release          |

A breaking change releases a major at every version, so the next one after `v0.4.0` releases `v1.0.0`.

A merge with no release makes no tag and publishes nothing to npm. Its changes to the package ship with the next release.

The rules are the `conventionalcommits` preset, which reads the `!`, with semantic-release's default rules. npm updates the README only on a publish, so a README change reaches npm with the next `feat:`, `fix:` or `perf:` release. `release.presetConfig.types` lists the types the release notes show, `docs` among them, so that release's notes list the docs commits since the last tag. `preset` and `presetConfig` sit at the root of `release` in `package.json`, where the commit analyzer and the release notes generator both read them. The preset package is a devDependency of the root `package.json`, where semantic-release loads it from, so the dry-run job runs `bun install` first.

## How npm publishing works

- The `Publish to npm` step of `release.yml` publishes from `packages/muxa`, after semantic-release made the tag. It runs `npm version` with the tag's version, then `release/install-packed-package.mjs`, which packs the package, checks with `@arethetypeswrong/cli` that the types of its exports resolve, installs the packed file into an empty directory and runs `muxa --version` there. A type that does not resolve, a wrong version or a failed install stops the step before the publish, and `npm publish` takes that packed file. The `build` job in `test.yml` runs the same check on each pull request.
- It runs only when a file the package ships from changed since the previous tag: a file in `packages/muxa/`, the root `README.md`, which the step copies into the package, or the root `LICENSE`, which the build writes into the package's `LICENSE.md`. `PUBLISHED_PATHS` in `release/npm-changes.mjs` is that list, and the script compares the previous tag with the new tag.
  - A release whose `feat:` or `fix:` commits change only a site (`apps/docs`) makes a tag and a GitHub release, and npm gets nothing. The next publish takes the newest tag's version, so the versions on npm skip numbers (`0.5.0`, then `0.5.3`).
  - `@den-ai/muxa` can get a minor or a major from a change to a site, because the repo has one version.
  - A change to `bun.lock` alone starts no publish. Each direct dependency has an exact version ([maintenance/updates/README.md](maintenance/updates/README.md#exact-pins)), so its update changes `packages/muxa/package.json`.
  - A failed publish leaves a red release run. The fix is a re-run of that run: it makes no new tag, reads the tag it made before, and publishes it. A later release does not publish it.
  - On a release pull request, the `Say whether the merge publishes to npm` step of the `semantic-release-dry-run` job logs the answer and the files behind it.
- Auth is trusted publishing (OIDC): npmjs.com trusts `.github/workflows/release.yml` in this repo, so no token exists anywhere, and npm adds provenance on its own. Renaming that file breaks the publish until the trust on npmjs.com names the new file; [npm keeps one trust per package](https://docs.npmjs.com/cli/v11/commands/npm-trust), so remove the old one first. With npm 11.15 or later, `npm trust list @den-ai/muxa` shows its id, `npm trust revoke --id <id> @den-ai/muxa` removes it, and `npm trust github @den-ai/muxa --file <workflow>.yml --repository dendotai/muxa --allow-publish -y` sets the new one. The owner approves with a second factor on npm's page; tick there to skip it for the next 5 minutes, and run the other commands in that time. [A new trust expires](https://docs.npmjs.com/trusted-publishers) when no publish through it succeeds within 2 days, so set it just before a release that publishes to npm.
- The `prepack` script in `packages/muxa/package.json` builds after `npm version` writes the version, so `muxa --version` prints the release.
- The comments in `release.yml` give the reason for each of its steps.

# Lint

The root `lint` script in [`package.json`](../../package.json) runs Biome on the repo, then markdownlint (`lint:md`), then the emoji check (`lint:emoji`, [`checks/emoji/check-emoji.mjs`](../emoji/check-emoji.mjs)), then the check of wrapped comments (`lint:comments`, [`wrapped-comments.mjs`](wrapped-comments.mjs)), then zizmor on the workflow files (`lint:workflows`, "Workflow files" below), then the `lint` script of each workspace that has one.

`lint-script.test.mjs` runs the script in a throwaway monorepo and fails when a workspace's own `lint` does not run or its failure does not fail the root script.

A warning fails lint too (`--error-on-warnings`), because a warning that passes is read by no one. Fix the code, or mute the line with its reason ([checks/README.md](../README.md), "A false alarm"). An info does not fail it: Biome has no flag for that.

## Imports

- `noImportCycles` fails when files import each other in a loop. A type-only import does not count. The order in which a loop is fixed is in [docs/agents/implementation.md](../../docs/agents/implementation.md), "Directory modules".
- `noRestrictedImports` fails an import past a directory's `index.ts`. In `packages/muxa` its pattern covers every directory. In `apps/docs`, where some directories only group files, it covers each directory that `biome.json` names: `@/simulated-screen` passes, `@/simulated-screen/screen` fails, and `./screen` inside the directory passes. A directory there that gets an `index.ts` as its entry gets its pattern in the same change.

## File names

`useFilenamingConvention` checks each directory's form, as the "File names" section of [`CLAUDE.md`](../../CLAUDE.md) gives it. `biome.json` holds the list: kebab-case for every file, then one `overrides` entry per directory with another form. `strictCase` is off, so `OAuthButton.tsx` and `useURL.ts` pass. The rule reads the names of TypeScript, JavaScript, HTML and SVG files, not of CSS, JSON or Markdown files, and never the name of a directory. A file whose name another program fixes is left out by its path in an `overrides` entry.

`file-names.test.mjs` lints empty files with good and bad names under the repo's config, and fails when the config stops flagging a bad one.

## Wrapped comments

`wrapped-comments.mjs` checks the "Line breaks" rule of [`CLAUDE.md`](../../CLAUDE.md) in the comments of each TypeScript, JavaScript and CSS file git tracks or would track. `bun run lint` fails on a comment point wrapped over several lines and names the file and the line; `bun run format:fix` joins it. Biome cannot do it: it leaves the text of a comment alone. Nothing checks Markdown.

- A comment line continues the point above it, unless that line ends a sentence (`.`, `!`, `?`, `:`, `;`, a bracket), a heading between dashes (`// --- setup ---`) or a link, because this repo writes the points of one comment on consecutive lines. So a heading with no full stop is joined to the text under it: end it with a full stop, or put an empty comment line after it.
- An empty comment line, a list item (`-`, `1.`, or `*` with a space after it) and a JSDoc tag (`@`) start a new point.
- A directive (`biome-ignore`, `@ts-expect-error`), a line indented past the comment's text, a fenced block, the code of an `@example`, commented-out code and a divider line (`// ----`) stay as written.
- Files a tool writes keep their comments: `_generated/`, `routeTree.gen.ts` and `.claude/skills/`.
- The check misses a wrapped line that looks like code: one that starts with a bracket or with a word such as `import`.
- A file with a syntax error is skipped, and Biome reports the error.

`wrapped-comments.test.mjs` holds each of these cases and runs the script in a scratch git repo.

## Workflow files

[zizmor](https://docs.zizmor.sh) checks the files in `.github/workflows/` and `.github/actions/` for security faults: a permission no job needs, a token that can do more than its step, a git login that later steps can read. GitHub's CodeQL check, which the repo setting runs on each PR, misses most of them. zizmor is a tool of `tools.toml` ([maintenance/tools/README.md](../../maintenance/tools/README.md)): the first `bun run lint` in a clone downloads it (9 MB), and later runs need no network until its version changes. A new version can bring a new audit, so an update PR can fail here; the fix goes into that PR as a commit by hand.

A finding of any severity fails. Most have one fix:

- `artipacked`: `persist-credentials: false` on the checkout. No job needs git's login: the repo is public, so a `git fetch` works without it, and semantic-release puts `GITHUB_TOKEN` into the address it pushes the tag to.
- `self-repository`: a local action is `$/.github/actions/setup`, not `./.github/actions/setup`. It needs GitHub's runner 2.336.0 or newer.
- `excessive-permissions`: `permissions: {}` on the workflow, and each job lists its own.
- `github-app`: the step that makes an app token lists each permission as a `permission-<name>` input. The app must hold each one, or the step fails.

A false alarm is excused on its line: `# zizmor: ignore[<audit>] <reason>`. There is no `zizmor.yml`: an ignore there is far from its line, and an empty one stops zizmor.

- `bun run lint:workflows`: checks the workflow files alone. `bun run lint:workflows ../other/.github` checks another directory too.

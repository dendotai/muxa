# Lint

The root `lint` script in [`package.json`](../../package.json) runs Biome on the repo, then markdownlint (`lint:md`), then the emoji check (`lint:emoji`, [`checks/emoji/check-emoji.mjs`](../emoji/check-emoji.mjs)), then the `lint` script of each workspace that has one.

`lint-script.test.mjs` runs the script in a throwaway monorepo and fails when a workspace's own `lint` does not run or its failure does not fail the root script.

A warning fails lint too (`--error-on-warnings`), because a warning that passes is read by no one. Fix the code, or mute the line with its reason ([checks/README.md](../README.md), "A false alarm"). An info does not fail it: Biome has no flag for that.

## Imports

- `noImportCycles` fails when files import each other in a loop. A type-only import does not count. The order in which a loop is fixed is in [docs/agents/implementation.md](../../docs/agents/implementation.md), "Directory modules".
- `noRestrictedImports` fails an import past a directory's `index.ts`. In `packages/muxa` its pattern covers every directory. In `apps/docs`, where some directories only group files, it covers each directory that `biome.json` names: `@/simulated-screen` passes, `@/simulated-screen/screen` fails, and `./screen` inside the directory passes. A directory there that gets an `index.ts` as its entry gets its pattern in the same change.

## File names

`useFilenamingConvention` checks each directory's form, as the "File names" section of [`CLAUDE.md`](../../CLAUDE.md) gives it. `biome.json` holds the list: kebab-case for every file, then one `overrides` entry per directory with another form. `strictCase` is off, so `OAuthButton.tsx` and `useURL.ts` pass. The rule reads the names of TypeScript, JavaScript, HTML and SVG files, not of CSS, JSON or Markdown files, and never the name of a directory. A file whose name another program fixes is left out by its path in an `overrides` entry.

`file-names.test.mjs` lints empty files with good and bad names under the repo's config, and fails when the config stops flagging a bad one.

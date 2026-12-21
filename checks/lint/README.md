# Lint

The root `lint` script in [`package.json`](../../package.json) runs Biome on the repo, then markdownlint (`lint:md`), then the emoji check (`lint:emoji`, [`checks/emoji/check-emoji.mjs`](../emoji/check-emoji.mjs)), then the `lint` script of each workspace that has one.

`lint-script.test.mjs` runs the script in a throwaway monorepo and fails when a workspace's own `lint` does not run or its failure does not fail the root script.

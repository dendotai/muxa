# Limitations

Gaps muxa accepts, each with its reason. A fix deletes its entry.

## Docker Compose services

- A Compose tab shows no Compose colours, because muxa passes `--ansi never` to keep the log file plain.

## Docker images

- Two versions of one image cannot run at once (`muxa -i redis:6 -i redis:7 redis7`): each gets its own volumes, but the second container fails with `port is already allocated`, because muxa maps each `EXPOSE` port to the same host port, so the app finds the service at its usual port.

## Format checks

- Nothing checks the format of the `.mdx` pages in `apps/docs/content/`, because Biome has no MDX handler yet. Biome tracks MDX support in [biomejs/biome#13137](https://github.com/biomejs/biome/issues/13137); a Biome release that handles `.mdx` closes the gap.

## Workspace patterns

muxa reads the workspace patterns of every package manager with one glob matcher, so a rare config can list other packages than the package manager does. One matcher per package manager would copy each one's rules for configs that nobody has reported.

- A directory that a `!` pattern leaves out and a later pattern names again: npm, Yarn 1 and Bun list it; muxa, pnpm and Yarn Berry leave it out.
- Yarn 1 reads no `!` pattern, so it leaves nothing out; muxa does.
- Under `**`, muxa skips only `node_modules`. pnpm also skips `bower_components`, Yarn Berry `.yarn`, and Bun `CMakeFiles`.
- Under `**`, muxa does not go into a symlinked directory. pnpm, Yarn Berry and Bun do.
- Yarn 1 skips a package with no `version`; muxa lists it.
- In a Deno `workspace`, muxa also reads `**` and `{a,b}`, which Deno does not.

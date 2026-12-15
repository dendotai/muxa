# Limitations

What muxa does not do.

## Docker Compose services

- The output of a Compose service has none of the colors that Compose adds, because the log file is plain text.

## Docker images

- Two versions of one image cannot run at the same time, as in `muxa -i redis:6 -i redis:7 redis7`. Both use the same port of your computer, so the second container stops with `port is already allocated`.

## Workspace patterns

muxa reads the workspace patterns of all package managers in the same way. In these rare cases, it does not find the same packages as your package manager:

- **A `!` pattern leaves out a directory, and a later pattern names it again.** npm, Yarn 1, and Bun include the directory. muxa, pnpm, and Yarn Berry leave it out.
- **A `!` pattern with Yarn 1.** Yarn 1 ignores the pattern. muxa leaves the directory out.
- **`**` and directories to skip.** muxa skips only `node_modules`. pnpm also skips `bower_components`, Yarn Berry skips `.yarn`, and Bun skips `CMakeFiles`.
- **`**` and symlinks.** muxa does not go into a symlinked directory. pnpm, Yarn Berry, and Bun do.
- **A package with no `version`.** Yarn 1 skips it. muxa includes it.
- **`**` and `{a,b}` in a Deno `workspace`.** muxa reads them. Deno does not.

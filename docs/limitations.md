# Limitations

What this project does not do, each entry with the reason why it is accepted. A gap found during work is fixed, opened as an issue, or accepted by the user; only an accepted one goes here. An entry is accepted only for the use its reason names: work that needs more decides it again, from the current docs of the tool it names, and never takes it as a limit of that tool. A change that removes a limitation deletes its entry. An entry that waits for something outside this project ends with a sentence that starts with "Ends when" and holds one link to check; an entry that waits for nothing has no such sentence.

## Docker Compose services

- Docker Compose's own messages have no colors, because muxa runs Compose with `--ansi never`.

## Docker images

- You can't run two versions of one image at once, as in `muxa -i redis:6 -i redis:7 redis7`. Both publish the same port, so the second container fails with `port is already allocated`.

## Save and quit

- If dekit fails partway through the start after Save and quit, the next start may not bring the saved processes back, because dekit drops what it saved once its runner starts. Only a forced error has caused this, so muxa doesn't save them again. Name the processes in the next `muxa` command to start them.

## Following logs

- `muxa logs -f` can leave out repeated lines when a log file fills up twice before the command looks again and the new file starts with the same lines as the last one. The files hold every line.

## Workspace patterns

muxa reads workspace patterns the same way for every package manager. In a few edge cases, it finds different packages than yours does:

- **A `!` pattern excludes a directory, and a later pattern includes it again.** npm, Yarn 1, and Bun include it. muxa, pnpm, and Yarn Berry leave it out.
- **A `!` pattern with Yarn 1.** Yarn 1 ignores it. muxa excludes the directory.
- **Directories that `**` skips.** muxa skips only `node_modules`. pnpm skips `bower_components` too, Yarn Berry skips `.yarn`, and Bun skips `CMakeFiles`.
- **`**` and symlinks.** muxa doesn't follow symlinked directories. pnpm, Yarn Berry, and Bun do.
- **A package without a `version`.** Yarn 1 skips it. muxa includes it.
- **`**` and `{a,b}` in a Deno `workspace`.** muxa supports them. Deno doesn't.

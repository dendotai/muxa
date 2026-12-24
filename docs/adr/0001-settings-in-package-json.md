---
status: accepted
---

# A project's Settings live in package.json, not in a muxa or mprocs file

## Context and Problem Statement

A macOS touchpad scrolls a process's output too fast to read, and the heading of the process list says nothing about the project (#1). Both need optional Settings, which change how muxa shows processes and keeps their output, and muxa needs one place for them.

Commands in scripts stay self-contained, so muxa reads no config for what runs.

## Considered Options

- **A `"muxa"` key in the project's own config file**
- **`.muxa.yaml`, `.muxa.toml`, or `.muxa.json` in a project**: a new file, plus a parser package for YAML or TOML; JSON allows no comments.
- **`bunfig.toml`**: exists only in Bun projects and needs a TOML parser under Node.
- **Docs that point to `mprocs.yaml`**: Settings carry the muxa name.
- **A `--scroll-speed` flag**: a shared script forces one person's speed on every teammate.
- **Command presets in a config file (`muxa --preset dev`)**: a preset decides what runs from a file, and commands in scripts stay self-contained.

## Decision Outcome

Chosen option: "A `"muxa"` key in the project's own config file", because muxa already parses `package.json`, so Settings need no new file and no parser package for it.

- **`package.json`.** Settings live under the `"muxa"` key of the root `package.json`.
- **Deno.** A Deno project often has a root `deno.json` or `deno.jsonc` and no `package.json` (22 of 40 Deno workspace repos on GitHub in issue #57), so in a directory with no `package.json` Settings live under the same `"muxa"` key of that file, which Deno accepts with no warning. Both Deno files allow comments, so reading them needs a JSONC parser. A directory with both files keeps `package.json` as the source.
- **No project.** A directory with none of these files belongs to no project, so Settings for its runs live in the user's own `~/.config/muxa/settings.json` (`XDG_CONFIG_HOME` when set): JSON with the same keys and no `muxa` key around them. A project never reads that file, so its Settings are the same for every teammate.
- **How dekit gets them.** `mouseScrollSpeed` goes into the `dekit.yaml` that muxa writes, and `processListTitle` names the directory that holds it ([ADR 0010](0010-processes-run-in-dekits-own-mode.md)). A `./mprocs.yaml` in the directory does not change a muxa run.
- **No scroll default of muxa's own.** The default of 5 lines, which mprocs set and dekit keeps, is fine, and a muxa default hides values set in `./mprocs.yaml`, which `dekit mprocs` read ([ADR 0002](0002-dekit-in-mprocs-mode-with-muxa-owned-logs.md)).

### Consequences

- Good, because `package.json` is always in git, so a value in Settings applies to every teammate.

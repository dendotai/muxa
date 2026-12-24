---
status: accepted
---

# Process flags take positional arguments, read by muxa's own parser

## Context and Problem Statement

A muxa command names several processes, each with up to three parts: a package, a script or command, and a tab name. Most CLIs give a flag one value, and a CLI framework (commander, yargs) parses only that shape. One value per flag forces the parts into one string with a delimiter (`-w "mobile:npx expo start --tunnel:expo"`).

## Considered Options

- **Positional arguments after each flag, read by muxa's own parser**
- **A delimiter inside one value (`-w "mobile:npx expo start:expo"`)**: it breaks on commands that hold the delimiter and needs nested quotes.
- **A CLI framework (commander, yargs)**: a variadic option takes every value up to the next flag, with no fixed parts and no optional name.

## Decision Outcome

Chosen option: "Positional arguments after each flag, read by muxa's own parser", because a process is then one flag and its parts, with no delimiter and fewer nested quotes.

Each flag that starts a process reads the arguments after it by position:

- `-c <command> [name]`
- `-s <package> <script> [name]`
- `-w <package> <command> [name]`
- `-d <service> [name]`
- `-i [KEY=value ...] <image> [name]`

The optional name is the next argument when it does not start with `-`. Basic mode (`muxa 'npm run dev' 'npm test'`) takes commands alone, and the two modes do not mix, because muxa cannot tell a command from a name there: a bare command before a flag stops with `Cannot mix basic and advanced arguments`, and one after a flag's parts stops with `Unexpected argument`. muxa parses arguments itself, with no CLI framework.

### Consequences

- Good, because muxa has one runtime dependency, `@dekit/cli`.
- Bad, because a tab name cannot start with `-`.
- Bad, because `-s` takes no script arguments: the slot after the script is the name. A script with arguments goes through `-w` or `-c`.
- Bad, because the grammar is public syntax in users' scripts, so a change to an argument's position breaks those scripts.

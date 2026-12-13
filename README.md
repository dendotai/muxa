# muxa

Run your entire dev stack in multiple virtual terminals with one concise command instead of long config files. Built-in monorepo support, preserved interactivity, and clean output.

```text
                                                ┌───────┬────────────────────────────────────┐
  ███╗   ███╗  ██╗   ██╗  ██╗  ██╗   █████╗     │  api  │ VITE v5.4.19  ready in 691 ms      │
  ████╗ ████║  ██║   ██║  ╚██╗██╔╝  ██╔══██╗    ├───────┤                                    │
  ██╔████╔██║  ██║   ██║   ╚███╔╝   ███████║    │ [web] │ ➜  Local:   http://localhost:5173/ │
  ██║╚██╔╝██║  ██║   ██║   ██╔██╗   ██╔══██║    ├───────┤ ➜  Network: use --host to expose   │
  ██║ ╚═╝ ██║  ╚██████╔╝  ██╔╝ ██╗  ██║  ██║    │  db   │ ➜  press h + enter to show help    │
  ╚═╝     ╚═╝   ╚═════╝   ╚═╝  ╚═╝  ╚═╝  ╚═╝    └───────┴────────────────────────────────────┘
```

```bash
# Before:
concurrently -n "api,web,db" "npm run dev --workspace=api" "npm run dev --workspace=web" "docker-compose up postgres"

# After:
muxa -s api dev -s web dev -c "docker-compose up postgres" db
```

## Command Breakdown

```text
muxa -s api dev -s web dev -c "docker-compose up postgres" db
     ── ─── ─── ────────── ── ──────────────────────────── ──
     │  │   │   │          │  │                            │
     │  │   │   │          │  │                            └── tab name (optional)
     │  │   │   │          │  └── command to run
     │  │   │   │          └── flag: run a command
     │  │   │   └── the same three parts, for the web package
     │  │   └── script in its package.json
     │  └── package
     └── flag: run a package's script
```

| Process                              | Tab name  | Why                                         | The `concurrently` part         |
| ------------------------------------ | --------- | ------------------------------------------- | ------------------------------- |
| `-s api dev`                         | `api:dev` | the package's directory name and the script | `"npm run dev --workspace=api"` |
| `-s web dev`                         | `web:dev` | the package's directory name and the script | `"npm run dev --workspace=web"` |
| `-c "docker-compose up postgres" db` | `db`      | the name after the command                  | `"docker-compose up postgres"`  |

A name after the script (`-s api dev backend`) replaces the default one, and `-c` without a name uses the command. In `concurrently`, the names are a list of their own (`-n "api,web,db"`).

## Why muxa?

When developing in a monorepo with multiple services, you need to run multiple processes simultaneously. While `concurrently` provides a simple CLI interface, it has output formatting issues and loses interactive features. `mprocs` handles output better but requires complex shell syntax or configuration files.

`muxa` combines the best of both worlds:

- Simple CLI interface like concurrently
- Superior output handling from dekit, the next version of mprocs
- Built-in workspace support for monorepos
- Preserves rich interactive features (Expo QR codes, Vite shortcuts, etc.)
- No configuration files required

## Installation

```sh
# bun
bun add -g @den-ai/muxa

# pnpm
pnpm add -g @den-ai/muxa

# npm
npm install -g @den-ai/muxa

# yarn 1
yarn global add @den-ai/muxa
```

## Usage

### Basic Usage

Run multiple commands in parallel:

```sh
# Basic mode - direct commands
muxa 'npm run dev' 'npm run test:watch'

# Advanced mode with -c flags
muxa -c 'npm run dev' -c 'npm run test:watch'

# With custom tab names
muxa -c 'npm run dev' api -c 'npm run test:watch' tests

# Tab names are optional
muxa -c 'npm run dev' api -c 'npm run test'
muxa -c 'npm run dev' -c 'npm run test' tests
```

### Workspace Script Support

Run package.json scripts from specific workspace packages without complex shell syntax:

```sh
# Run scripts in specific packages
muxa -s backend dev -s frontend start

# With custom names
muxa -s backend dev api -s frontend start web

# Using different package identifiers
muxa -s @myapp/backend dev        # by package.json name
muxa -s packages/backend dev      # by relative path
muxa -s backend dev               # by directory name (if unique)
muxa -s . dev                     # the directory you run muxa from

# Mix with regular commands
muxa -s backend dev -c 'echo "Starting servers..."'
```

### Run Commands in Workspace Directories

```sh
# Run arbitrary commands in workspace directories
muxa -w backend 'npm run dev' dev
muxa -w mobile 'npx expo start' expo
```

### Complex Commands

```sh
# Commands with shell operators
muxa -c 'npm run build && npm test' -c 'echo "Done" || exit 1'
```

## Command Line Options

- `-c, --command <command> [name]` - Run any command in the directory you run muxa from
- `-s, --script <package> <script> [name]` - Run a package's `package.json` script
- `-w, --workspace <package> <command> [name]` - Run any command in a package's directory
- `-d, --docker-compose <service> [name]` - Run a service of the directory's Docker Compose file, and each service it depends on
- `-i, --image [KEY=value ...] <image> [name]` - Run a Docker image, with its ports on `127.0.0.1` and its data kept between runs
- `-k, --kill-others` - When one process exits, stop every process and exit with its code
- `--dep <tab name>` - After a process's parts: start it once that process is ready
- `--ready <check>` - After a process's parts: when it counts as ready: `tcp:<port>`, `http://<url>`, `log:<text>`, `cmd:<command>`, or `file:<path>`; with none, once it starts
- `-h, --help` - Display help
- `-V, --version` - Display version
- `workspaces`, `ws` - List the packages muxa finds
- `logs <process> [-f, --follow]` - Print a process's output since the last start; `-f` prints new output until `Ctrl+C`
- `restart <process>`, `stop <process>`, `start <process>` - Restart, stop, or start a process of the running muxa
- `migrate [--dry-run] [-y, --yes]` - Try a muxa command in place of each parallel script in `package.json`, then replace it; `--dry-run` lists the scripts and changes nothing
- `check` - List the scripts `muxa migrate` replaces
- `clean [-y, --yes]` - Delete the log files of every directory where muxa ran

A first word of `workspaces`, `ws`, `check`, `migrate`, `logs`, `restart`, `stop`, `start` or `clean` is a muxa command. To run a program with one of these names, use `-c`: `muxa -c logs`.

`-s` takes no script arguments; use `-w backend 'npm run test -- --watch'` for those.

Without a name in the command, the tab name is the command (`-c` and basic mode), the package's directory and the script (`-s`: `backend:dev`, or `.:dev` for `.`), the package's directory (`-w`), the Compose service (`-d`), or the last part of the image name, with no tag (`-i`: `postgres:16` gives `postgres`). A name does not start with `-`. When two processes have one name, given in the command or taken from a package, muxa asks before it starts them, and a `--dep` on that name stops muxa.

## Keys

| Key                                 | Effect                                                           |
| ----------------------------------- | ---------------------------------------------------------------- |
| `j`, `k`, `Down`, `Up`, or a click  | Select a process                                                 |
| `Ctrl+A`                            | Switch between the process list and the output, to type into it  |
| `Ctrl+C`                            | Send `Ctrl+C` to the selected process                            |
| `s` `x` `r`                         | Start, stop, restart the selected process                        |
| `Page Up`, `Page Down`, mouse wheel | Scroll the output                                                |
| `z`                                 | Show only the output; `Ctrl+A` goes back                         |
| `v`                                 | Copy mode                                                        |
| `p`                                 | All commands                                                     |
| `q`, then `x` or `s`; or `Q`        | Quit: stop every process and exit                                |
| `q`, then `d`                       | Detach: exit and leave every process running                     |
| `q`, then `r`                       | Switch project: open the screen of a runner in another directory |

Without `-k`, every other process keeps running when one exits, and muxa stays open until you quit. After Detach, `muxa` in the same directory opens the screen on the running processes again.

## Logs for Agents

muxa writes each process's output to `.muxa/logs/<process>.log`, the screen's hidden processes and scrolled-off lines included. In a directory with no `package.json`, `deno.json` or `deno.jsonc`, it writes to `~/.local/state/muxa/logs/<directory>/` (`$XDG_STATE_HOME`). An agent such as Claude Code reads it there, or with `muxa logs <process>`.

To tell your agent, add this line to your `CLAUDE.md`:

```text
For a process's output under muxa, run `muxa logs <process>`.
```

muxa offers to add it once at start, when neither `CLAUDE.md` nor `AGENTS.md` mentions `muxa logs`. After `n`, it does not ask again.

## Settings

Optional. Add a `muxa` key to the `package.json` in the directory you run muxa from, or to its `deno.json` or `deno.jsonc` when it has no `package.json`:

```json
{
  "muxa": {
    "mouseScrollSpeed": 1,
    "processListTitle": "Dev",
    "logs": {
      "maxSizePerProcess": "100MB",
      "maxSizeTotal": "500MB"
    }
  }
}
```

- `mouseScrollSpeed` - Lines to scroll per mouse or touchpad scroll event, a whole number of 1 or more. dekit scrolls 5 by default.
- `processListTitle` - Heading above the process list, a non-empty string. By default, the `name` in that file, or the directory name.
- `logs.maxSizePerProcess`, `logs.maxSizeTotal` - Size limits for the log files, as a number with `KB`, `MB`, or `GB`. The values above are the defaults in a project.

In a directory with none of these files, muxa reads the same keys from `~/.config/muxa/settings.json`. There, the default limits are `50MB` and, for all such directories together, `200MB`.

## Environment Variables

- `FORCE_COLOR` - muxa sets it to `1` for every process, unless you set a value
- `MUXA_RUNNING` - muxa sets it to `1` for every process, and starts no process when it is set, so a script that muxa runs cannot start muxa
- `MUXA_DEBUG=1` - Print what muxa detected and the dekit command
- `MUXA_TEST_MODE=true` - Print the `dekit.yaml` and the dekit commands, and start nothing

## Exit Codes

- The exit code of the process that ended, with `-k`; 128 plus the signal's number when a signal stopped it
- `0` - You quit muxa, even when a process failed, or a signal stopped it. Also `restart`, `stop` and `start` that reached the process
- `1` - muxa stopped before it started any process: a bad argument, an unknown package or script, a Settings error, a rejected duplicate name, a declined replacement of a running process (always declined with no terminal), a declined start without log files, muxa inside muxa, no terminal, no dekit binary for the platform, or a dekit that fails to start. Also `logs` with no log file for the process, and `restart`, `stop` and `start` that did not reach it

## Important Usage Notes

### Argument Modes

`muxa` supports two modes that cannot be mixed:

1. **Basic mode** - Commands as direct arguments (no flags):

   ```sh
   muxa 'npm run dev' 'npm run test'
   ```

2. **Advanced mode** - Using flags (`-c`, `-s`, `-w`, `-d`, `-i`) for more control:

   ```sh
   muxa -c 'npm run dev' -c 'npm run test'
   ```

> [!IMPORTANT]  
> You cannot mix these modes.

```sh
# ❌ This will error
muxa 'npm run dev' -c 'npm run test'

# ✅ Use one mode consistently
muxa 'npm run dev' 'npm run test'
# OR
muxa -c 'npm run dev' -c 'npm run test'
```

### Workspace Resolution

`-s` and `-w` take a package by any of these:

- The `name` in its `package.json`, or in its `deno.json` in a Deno workspace (`@myapp/backend`)
- Its relative path (`packages/backend`, `./packages/backend`)
- Its directory name (`backend`), when only one package has it and no package has it as its name

If several packages have the directory name, muxa shows them all:

```text
Error: Ambiguous package identifier 'backend'
Found multiple matches:
  - @myapp/backend (packages/backend)
  - @tools/backend (tools/backend)
Please use the full package name or path.
```

muxa reads the workspaces (`package.json`, `pnpm-workspace.yaml`, or the `workspace` field of `deno.json`) of the directory you run it from, with the glob patterns the package managers read: `packages/*`, `packages/**`, `{a,b}`, `tools/cli`, and `!` to leave a directory out.

### Package Manager Detection

`-s` runs a script with the first match, in the directory you run muxa from:

1. A lockfile: `bun.lock` or `bun.lockb`, `yarn.lock`, `pnpm-lock.yaml`, then `package-lock.json`
2. Deno, with `deno.lock`, a `deno.json` or `deno.jsonc` with a `workspace` field, or either file with no `package.json`: `deno task <task>`
3. The `packageManager` field in `package.json`
4. npm

muxa uses npm when the detected package manager is not in your `PATH`. For Deno it exits instead, because npm cannot run a `deno.json` task.

### Shell Wrapping

dekit runs a command without a shell. muxa runs a command through `sh -c` when it contains:

- Shell operators and redirections (`&`, `|`, `;`, `>`, `<`)
- Glob patterns (`*`, `?`, `[`, `]`) or text in braces (`{a,b}`)
- Variables (`$VAR`, `${VAR}`)
- Subshells and command substitution (`(...)`, `$(...)`, `` `...` ``)
- A `~` at the start of a word or after `:`
- A backslash or a quote
- A variable set before the command (`NODE_ENV=production npm run build`)
- A `#` at the start of a word, or a line break
- A shell keyword or builtin as its first word (`if`, `cd`, `exit`, `export`)

Commands from `-s` and `-w` follow the same rules; they run in the package directory.

## Examples

### Monorepo Development

```sh
# Run backend API and frontend dev servers
muxa -s apps/api dev -s apps/web dev

# Run with custom names for cleaner output
muxa -s apps/api dev backend -s apps/web dev frontend

# Include a database setup command
muxa -c 'docker-compose up' db -s apps/api dev api
```

### Testing Workflow

```sh
# Run tests in watch mode alongside development
muxa -s backend dev -s backend test:watch tests

# Run tests in different workspaces
muxa -s backend test -s frontend test

# Stop the server when the end-to-end tests end, and exit with their code
muxa -k -s backend dev -s e2e test
```

### Build Pipeline

```sh
# Build multiple packages in parallel
muxa -s shared build -s backend build -s frontend build

# With conditional execution
muxa -c 'npm run lint && npm run build' -c 'npm test || exit 1'
```

## Comparison with Alternatives

### vs concurrently

- Preserves interactive features (Expo QR codes, Vite shortcuts)
- Better output formatting
- Built-in workspace support
- Cleaner syntax for complex commands
- `npx @den-ai/muxa migrate` converts the `concurrently`, `run-p` and `npm-run-all --parallel` scripts of a `package.json`

### vs mprocs (direct usage)

- Simple CLI interface
- No configuration files needed
- Automatic shell wrapping
- Workspace-aware commands

### vs npm-run-all / yarn workspaces run

- Works with any package manager
- More flexible command composition
- Better terminal UI with dekit
- Mix workspace and non-workspace commands

## Requirements

- Node.js >= 22.17, or Bun through `bun run` or `bunx`
- macOS, Linux, or Windows through WSL
- dekit (automatically installed as dependency)

Full documentation, with muxa's limitations: [docs.den.ai/muxa](https://docs.den.ai/muxa).

## Parser API

`@den-ai/muxa/parser` exports how muxa reads its command line, for a program that shows muxa commands without running them.

```ts
import { parseArguments, shellWords } from "@den-ai/muxa/parser";

const words = shellWords("muxa -s api dev -c 'docker compose up postgres' db");
const result = parseArguments(words.slice(1));
```

- `shellWords` splits a command into words as a shell does, with quotes, and expands nothing.
- `parseArguments` takes muxa's arguments without `muxa` and returns what muxa would run. It throws a `ParseError` for arguments muxa rejects.
- `OPTIONS` lists each option muxa reads, as `muxa --help` prints it: its `long` and `short` form, its `argument`, its `description`, and its `group`, the help section that lists it. `MuxaOption` is the type of one row, and `OptionName` the long name of any option.
- The API follows semver: a change to its types is a major release.

## Contributing

Contributions are welcome! Please check out the [GitHub repository](https://github.com/dendotai/muxa).

## License

[MIT](./LICENSE)

# muxa

muxa runs several commands side by side in one terminal, with monorepo awareness, on top of dekit.

## Language

**Settings**:
Optional values under the `muxa` key of the root `package.json`, or of the root `deno.json` or `deno.jsonc` when the directory has no `package.json`, or in `~/.config/muxa/settings.json` for runs in a directory with none of these files.
_Avoid_: config, configuration file, mprocs settings

**Process**:
One command that muxa starts, with the programs it starts.
_Avoid_: app, tab, task

**Compose service**:
A service of the directory's Docker Compose file that `-d` names. muxa runs each one as its own process.
_Avoid_: container

**Image**:
A Docker image that `-i` names. muxa runs each one as its own process.
_Avoid_: container

**Dependency**:
A process that another process names with `--dep`. muxa starts it first, and the other process starts once it is ready.

**Ready**:
A process is ready when its `--ready` check passes, or once it starts when it has none.

**Added dependency**:
A Compose service that muxa starts because a named Compose service depends on it. Its tab name ends with a space and `*`.

**Package**:
A directory of the monorepo that `-s` and `-w` name.
_Avoid_: app

**Workspace**:
The directory muxa runs in, with the package manager that runs its scripts and the packages that `muxa workspaces` lists.
_Avoid_: project, monorepo config

**Log file**:
A file that holds the output of one process: `<process>.log`, or `<process>.log.1` for the output before the last rotation.

**Log directory**:
The directory that holds the log files of the processes started in one directory: `.muxa/logs`, or a directory in `~/.local/state/muxa/logs/` when the directory has no `package.json`, `deno.json`, or `deno.jsonc`. `muxa clean` deletes the log files of every log directory in the log directory list.
_Avoid_: folder

**Rotation**:
The copy of `<process>.log` to `<process>.log.1`, after which muxa empties `<process>.log`.

**Start line**:
The line `=== muxa started <date time> ===` that opens a run in a log file.

**Open run**:
A runner that runs. Its processes keep running after the screen closes with `d`.

**Verb**:
A first word that acts on one process: `logs`, `restart`, `stop`, `start`.

**Reserved word**:
A first word that muxa does not run as a command.

**Tab name**:
The name of a process in the process list.
_Avoid_: process name, for the Tab name alone

**Runner**:
dekit's program that runs every process of one directory. A directory has one runner.

**muxad**:
The hidden task in the runner that rotates the log files and takes later background jobs.

**Product page**:
The page at `den.ai/muxa` that presents muxa. It is its own app, beside the docs.
_Avoid_: landing page, home page

**Sample project**:
The made-up monorepo that the product page shows in its editor window: a shop with an `api` package, a `web` package and a database.

**Editor window**:
The window on the product page that shows the sample project: a file tree, the open file, a preview, and a terminal panel with the simulated screen.

**Preview**:
The pane of the editor window that runs the shop of the sample project as a browser does: an address with back and reload, and the page that `web/src/App.tsx` draws.

**Command line**:
The muxa command that the product page shows below the editor window. A visitor edits it, and the process list of the simulated screen follows.

**Simulated screen**:
The muxa screen that the product page draws as text, from a capture of the real muxa.

**Zoom**:
The screen with only the output of the selected process, which `z` shows.

**Quit menu**:
The menu that `q` opens on the screen, with four entries: Quit, Save and quit, Detach, Switch project.

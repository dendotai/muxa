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

**Screen**:
The process list that `muxa` shows in a terminal. Several screens can show one runner.

**Detach**:
The quit choice `d`, which closes the screen and leaves the processes running.

**Save and quit**:
The quit choice `s`, which stops every process and brings them back on the next start.

**Saved process**:
A process that Save and quit stopped, until the next start brings it back.

**Open run**:
A runner that runs. Its processes keep running after the screen closes with Detach.

**Verb**:
A first word that acts on one process: `logs`, `restart`, `stop`, `start`.

**Reserved word**:
A first word that muxa does not run as a command.

**Option**:
A word of muxa's command line that starts with `-`, such as `-c` or `--dep`.

**Tab name**:
The name of a process in the process list.
_Avoid_: process name, for the Tab name alone

**Runner**:
dekit's program that runs every process of one directory. A directory has one runner.

**muxad**:
The hidden task in the runner that rotates the log files and takes later background jobs.

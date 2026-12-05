# muxa

muxa runs several commands side by side in one terminal, with monorepo awareness, on top of dekit.

## Language

**Settings**:
Optional values under the `muxa` key of the root `package.json`, or of the root `deno.json` or `deno.jsonc` when the folder has no `package.json`, or in `~/.config/muxa/settings.json` for runs in a folder with none of these files.
_Avoid_: config, configuration file, mprocs settings

**Process**:
One command that muxa starts, with the programs it starts.
_Avoid_: app, tab, task

**Compose service**:
A service of the folder's Docker Compose file that `-d` names. muxa runs each one as its own process.
_Avoid_: container

**Image**:
A Docker image that `-i` names. muxa runs each one as its own process.
_Avoid_: container

**Dependency**:
A process that another process names with `--dep`. muxa starts it first, and the other process starts once it is ready.

**Ready**:
A process is ready when its `--ready` check passes, or once it starts when it has none.

**Added dependency**:
A Compose service that muxa starts because a named Compose service depends on it. Its tab name ends with ` *`.

**Package**:
A folder of the monorepo that `-s` and `-w` name.
_Avoid_: app

**Log file**:
A file that holds the output of one process: `<process>.log`, or `<process>.log.1` for the output before the last rotation.

**Log folder**:
The folder that holds the log files of the processes started in one folder: `.muxa/logs`, or a folder in `~/.local/state/muxa/logs/` when the folder has no `package.json`, `deno.json`, or `deno.jsonc`. `muxa clean` deletes the log files of every log folder in the log folder list.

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
dekit's program that runs every process of one folder. A folder has one runner.

**muxad**:
The hidden task in the runner that rotates the log files and takes later background jobs.

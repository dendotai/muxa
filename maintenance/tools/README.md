# Tools

`install-tools.sh` downloads each command-line tool listed in `tools.toml` at the project root and links its executable into `.tools/bin/`, which git ignores. Nothing is built from source: each tool comes as the release file its author publishes on GitHub. `tools.toml` holds zizmor, which `bun run lint` runs on the workflow files ([checks/lint/README.md](../../checks/lint/README.md#workflow-files)).

Each table in `tools.toml` is one tool:

- the table name is the name of the executable at the top level of the release file;
- `repo` is the GitHub repo, `version` the release tag, and `file` the `.zip` or `.tar.gz` in that release. A tool with one file per machine has a name in `file` that the script fills in:
  - `{target}`: Rust's name of the machine that installs it (`aarch64-apple-darwin`, `x86_64-unknown-linux-gnu`);
  - `{os_arch}`: the name that GoReleaser, the release tool of many Go projects, gives it (`darwin_all`, `linux_amd64`, `linux_arm64`);
  - `{version}`: `version` without its `v`.

```toml
[zizmor]
repo = "zizmorcore/zizmor"
version = "v1.33.1"
file = "zizmor-{target}.tar.gz"
```

A new tool of the same kind is one more table, with no new install code. Renovate reads `repo` and `version` from every table, with `version` on the line after `repo`, and opens a PR when a tool has a new release (`maintenance/updates/README.md`). `maintenance/updates/build-dependency-snapshot.mjs` sends zizmor to the dependency graph as a Rust crate, so another tool needs its own package URL in `toolUrls` there.

The script downloads only a version that is not in `.tools/` yet, so a second run makes no network call. It keeps a copy of `tools.toml` beside each tool it installs, so a script that runs a tool installs it again first when the two differ (`cmp -s tools.toml .tools/zizmor/tools.toml`), and a moved pin takes effect. GitHub's machines start empty, so the `lint` job in `.github/workflows/lint.yml` downloads zizmor on each run, in about a second.

- `maintenance/tools/install-tools.sh`: installs every tool in `tools.toml` into `.tools/bin/`, and with a name (`maintenance/tools/install-tools.sh zizmor`) only that one. Script, because the `lint:workflows` script runs it.

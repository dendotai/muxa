# Contributing to `muxa`

How to set up the repo, run its checks, and send a change. The docs for people who use muxa are at <https://den.ai/muxa/docs>.

## Prerequisites

- Bun, at the version that `packageManager` in the root `package.json` names.
- Node, at the version in `.node-version`: the tests run on Node ([docs/agents/testing.md](docs/agents/testing.md)).

[maintenance/updates/README.md](maintenance/updates/README.md) says how both versions are kept current.

## Getting Started

```bash
git clone https://github.com/dendotai/muxa.git
cd muxa
bun install           # also turns on the git hooks (checks/githooks/README.md)
bun run muxa:local    # runs muxa from its TypeScript source, with no build
```

## Repo Layout

- `packages/muxa`: the `@den-ai/muxa` package ([docs/agents/implementation.md](docs/agents/implementation.md)).
- `apps/docs`: the docs site ([apps/docs/README.md](apps/docs/README.md)).
- `checks`: where each check runs ([checks/README.md](checks/README.md)).
- `checks/githooks`: the installer and test of the git hooks in `.githooks/` ([checks/githooks/README.md](checks/githooks/README.md)).
- `maintenance/tools`: the installer of the command-line tools that `tools.toml` lists ([maintenance/tools/README.md](maintenance/tools/README.md)).
- `maintenance/updates`: the dependency updates ([maintenance/updates/README.md](maintenance/updates/README.md)).
- `release`: the scripts of the release workflow ([RELEASING.md](RELEASING.md)).
- `docs/adr`: the architecture decisions ([docs/adr/README.md](docs/adr/README.md)).
- `docs/agents`: the docs that coding agents read first.
- `docs/limitations.md`: what muxa does not do, which the docs site's Limitations page includes. A fix deletes its entry.
- `GLOSSARY.md`: the terms that code, issues and docs use.

## Scripts

Run them at the repo root:

```bash
bun run test        # every unit and integration test; downloads Chromium once, and fails on code no test runs (checks/tests/README.md)
bun run build       # builds every workspace
bun run check       # typecheck, lint and format
bun run check:fix   # fixes what lint and format can fix
bun run typecheck   # TypeScript
bun run lint        # Biome, markdownlint, the emoji check (`checks/emoji/`), the wrapped-comment check, zizmor on the workflow files, which the first run downloads (`checks/lint/README.md`), and each workspace's own lint
bun run format      # Biome formatting; `format:fix` writes it, and joins each comment point wrapped over several lines
```

## Making a Change

- Branch from `dev`.
- Add or change the tests for the change ([docs/agents/testing.md](docs/agents/testing.md)), and run `bun run check` and `bun run test`.
- Give each commit a conventional prefix (`feat:`, `fix:`, `docs:`, …). The prefix sets the next version ([RELEASING.md](RELEASING.md)).
- Push the branch and open a pull request into `dev`.

## Questions

Open an issue, after a search of the open and closed issues and pull requests.

# muxa

Run all the processes of your dev stack in one terminal, with one command and no config file.

<p align="center"><img src="https://den.ai/muxa/docs/readme-header.svg" alt="A terminal runs muxa, which starts three processes: api:dev, web:dev and db"></p>

```bash
# Before:
concurrently -n "api,web,db" "npm run dev --workspace=api" "npm run dev --workspace=web" "docker compose up postgres"

# After:
muxa -s api dev -s web dev -c "docker compose up postgres" db
```

## Install

Add muxa to your project:

```sh
npm install -D @den-ai/muxa
npx muxa 'npm run dev' 'npm run test:watch'
```

Or try it without installing:

```sh
npx @den-ai/muxa 'npm run dev' 'npm run test:watch'
```

You need Node.js 22.17 or later, on macOS or Linux. [Install muxa](https://den.ai/muxa/docs/guides/installation) has the commands for Bun, pnpm, and Yarn, and the global install.

## Docs

- Tutorial: [Your first run](https://den.ai/muxa/docs/tutorial)
- How-to guides:
  - [Run workspace scripts in a monorepo](https://den.ai/muxa/docs/guides/workspace-scripts)
  - [Start processes in order](https://den.ai/muxa/docs/guides/start-order)
  - [Run a database as a process](https://den.ai/muxa/docs/guides/docker)
  - [Give a coding agent your processes' output](https://den.ai/muxa/docs/guides/logs-for-agents)
  - [Run a second muxa in one directory](https://den.ai/muxa/docs/guides/second-muxa)
  - [Restart, stop, and start one process](https://den.ai/muxa/docs/guides/restart-stop-start)
- Reference:
  - [CLI](https://den.ai/muxa/docs/reference/cli)
  - [Keys](https://den.ai/muxa/docs/reference/keys)
  - [Settings](https://den.ai/muxa/docs/reference/settings)
  - [Log files](https://den.ai/muxa/docs/reference/log-files)
  - [Exit codes](https://den.ai/muxa/docs/reference/exit-codes)
  - [Environment variables](https://den.ai/muxa/docs/reference/environment-variables)
  - [Limitations](https://den.ai/muxa/docs/reference/limitations)
  - [Parser API](https://den.ai/muxa/docs/reference/parser-api)
- Explanation:
  - [How muxa works](https://den.ai/muxa/docs/explanation/how-muxa-works)
  - [Comparison](https://den.ai/muxa/docs/explanation/comparison)

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/dendotai/muxa). [CONTRIBUTING.md](https://github.com/dendotai/muxa/blob/main/CONTRIBUTING.md) explains how to run and test muxa.

## License

[MIT](https://github.com/dendotai/muxa/blob/main/LICENSE)

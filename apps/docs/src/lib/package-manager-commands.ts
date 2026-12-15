import type { packageManagers } from "./package-manager";

export type PackageManager = (typeof packageManagers)[number][0];

type Commands = {
  run(script: string): string;
  /** `npm test` and `npm start`, which need no `run`; `bun test` is Bun's own test runner */
  script(script: string): string;
  runIn(script: string, workspace: string): string;
  /** A program of an installed package */
  exec: string;
  /** A package that is not installed */
  download: string;
  addDev: string;
  addGlobal: string;
};

const commands: Record<Exclude<PackageManager, "npm">, Commands> = {
  bun: {
    run: (script) => `bun run ${script}`,
    script: (script) => `bun run ${script}`,
    runIn: (script, workspace) => `bun run --filter=${workspace} ${script}`,
    exec: "bunx",
    download: "bunx",
    addDev: "bun add -d",
    addGlobal: "bun add -g",
  },
  pnpm: {
    run: (script) => `pnpm run ${script}`,
    script: (script) => `pnpm ${script}`,
    runIn: (script, workspace) => `pnpm --filter=${workspace} run ${script}`,
    exec: "pnpm exec",
    download: "pnpm dlx",
    addDev: "pnpm add -D",
    addGlobal: "pnpm add -g",
  },
  yarn: {
    run: (script) => `yarn run ${script}`,
    script: (script) => `yarn ${script}`,
    runIn: (script, workspace) => `yarn workspace ${workspace} run ${script}`,
    exec: "yarn",
    download: "yarn dlx",
    addDev: "yarn add -D",
    addGlobal: "yarn global add",
  },
};

/**
 * `text` with each npm command in it as this package manager writes it. The pages hold the npm
 * form alone. A placeholder (`npm run <script>`) tells of npm itself, so it stays.
 */
export function commandFor(manager: PackageManager, text: string): string {
  if (manager === "npm") return text;
  const { run, script, runIn, exec, download, addDev, addGlobal } = commands[manager];
  return (
    text
      .replace(/\bnpm install -D (?=[@\w])/g, `${addDev} `)
      .replace(/\bnpm install -g (?=[@\w])/g, `${addGlobal} `)
      .replace(/\bnpm run ([\w:.-]+) --workspace=([@\w/-]+)/g, (_, name, workspace) =>
        runIn(name, workspace),
      )
      // Only npm needs `--` before the arguments of a script
      .replace(/\bnpm run (\w[\w:.-]*)(?: --(?= ))?/g, (_, name) => run(name))
      .replace(/\bnpm (test|start)\b/g, (_, name) => script(name))
      // concurrently's short form of `npm run`
      .replace(/\bnpm:(?=\w)/g, `${manager}:`)
      // A scoped name is a package that the reader has not installed, any other a program of the project
      .replace(/\bnpx (?=@)/g, `${download} `)
      .replace(/\bnpx (?=\w)/g, `${exec} `)
      .replace(/\busing npm workspaces\b/g, `using ${manager} workspaces`)
  );
}

export const hasCommand = (text: string) => commandFor("bun", text) !== text;

/** A code block's text, with a comment where only some versions of Yarn have the command */
export function blockFor(manager: PackageManager, text: string): string {
  const converted = commandFor(manager, text);
  if (/^yarn dlx /m.test(converted)) return `# Yarn 2 and later\n${converted}`;
  if (/^yarn global add /m.test(converted))
    return `# Yarn 1 only: Yarn 2 and later have no global installs\n${converted}`;
  return converted;
}

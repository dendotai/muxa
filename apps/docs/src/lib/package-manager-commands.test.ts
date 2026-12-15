import { describe, expect, test } from "vitest";
import { blockFor, commandFor, hasCommand } from "./package-manager-commands";

describe("a command of npm, for each package manager", () => {
  test.each([
    ["npm run dev", "bun run dev", "pnpm run dev", "yarn run dev"],
    ["npm test", "bun run test", "pnpm test", "yarn test"],
    ["npm start", "bun run start", "pnpm start", "yarn start"],
    [
      "npm run dev -- --port 1",
      "bun run dev --port 1",
      "pnpm run dev --port 1",
      "yarn run dev --port 1",
    ],
    [
      "npm run dev --workspace=api",
      "bun run --filter=api dev",
      "pnpm --filter=api run dev",
      "yarn workspace api run dev",
    ],
    ['"npm:dev:*"', '"bun:dev:*"', '"pnpm:dev:*"', '"yarn:dev:*"'],
    ["npx vite --port 1", "bunx vite --port 1", "pnpm exec vite --port 1", "yarn vite --port 1"],
    ["npx @den-ai/muxa", "bunx @den-ai/muxa", "pnpm dlx @den-ai/muxa", "yarn dlx @den-ai/muxa"],
    ["npm install -D x", "bun add -d x", "pnpm add -D x", "yarn add -D x"],
    ["npm install -g x", "bun add -g x", "pnpm add -g x", "yarn global add x"],
    [
      "muxa -c 'npm run a && npm test' a -w b 'npx vite'",
      "muxa -c 'bun run a && bun run test' a -w b 'bunx vite'",
      "muxa -c 'pnpm run a && pnpm test' a -w b 'pnpm exec vite'",
      "muxa -c 'yarn run a && yarn test' a -w b 'yarn vite'",
    ],
  ])("%s", (npm, bun, pnpm, yarn) => {
    expect(commandFor("npm", npm)).toBe(npm);
    expect(commandFor("bun", npm)).toBe(bun);
    expect(commandFor("pnpm", npm)).toBe(pnpm);
    expect(commandFor("yarn", npm)).toBe(yarn);
  });
});

test.each([
  "npm run <script>",
  "pnpm run dev",
  "npm-run-all --parallel dev:web dev:api",
  "package-lock.json",
  "sudo npm install -g",
])("%s has no command to convert", (text) => {
  expect(hasCommand(text)).toBe(false);
});

test("a block says which Yarn has the command", () => {
  expect(blockFor("yarn", "npx @den-ai/muxa")).toBe("# Yarn 2 and later\nyarn dlx @den-ai/muxa");
  expect(blockFor("yarn", "npm install -g x")).toBe(
    "# Yarn 1 only: Yarn 2 and later have no global installs\nyarn global add x",
  );
  expect(blockFor("yarn", "npm run dev")).toBe("yarn run dev");
});

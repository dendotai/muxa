import { renderToMarkdown } from "fumadocs-core/server";
import { expect, test } from "vitest";
import { markdownComponents } from "./markdown-components";

const {
  CommandExplainer,
  InSimulator,
  InSimulatorHeader,
  OptionsTable,
  PackageManagerCode,
  PackageManagerTabs,
  SimulatedScreen,
  Tab,
  Tabs,
} = markdownComponents;

test("a command explainer is its command, and the simulated screen is nothing", async () => {
  expect(await renderToMarkdown(<CommandExplainer command="muxa -k 'npm run dev'" />)).toBe(
    "```bash\nmuxa -k 'npm run dev'\n```",
  );
  expect(await renderToMarkdown(<SimulatedScreen />)).toBe("");
});

test("the column In the simulator says yes or no", async () => {
  expect(await renderToMarkdown(<InSimulatorHeader />)).toBe("In the simulator");
  expect(await renderToMarkdown(<InSimulator has />)).toBe("Yes");
  expect(await renderToMarkdown(<InSimulator />)).toBe("No");
});

test("the options table is a Markdown table", async () => {
  const text = await renderToMarkdown(<OptionsTable group="other" />);
  expect(text).toMatch(/^\| Option\s+\| Arguments\s+\| Description\s+\|\n/);
  expect(text).toContain("[`-h`, `--help`](#help)");
});

test("a command that the build wrote for each package manager shows its npm form alone", async () => {
  const commands = {
    bun: "bun run dev",
    pnpm: "pnpm run dev",
    npm: "npm run dev",
    yarn: "yarn run dev",
  };
  expect(await renderToMarkdown(<PackageManagerCode {...commands} />)).toBe("`npm run dev`");
  expect(
    await renderToMarkdown(
      <PackageManagerTabs>
        <Tab value="Bun" commandOf="bun">
          bun run dev
        </Tab>
        <Tab value="npm" commandOf="npm">
          npm run dev
        </Tab>
      </PackageManagerTabs>,
    ),
  ).toBe("npm run dev");
});

test("a tab of the page's own keeps its name and its content", async () => {
  expect(
    await renderToMarkdown(
      <Tabs>
        <Tab value="macOS">
          <p>Use brew</p>
        </Tab>
        <Tab value="Linux">
          <p>Use apt</p>
        </Tab>
      </Tabs>,
    ),
  ).toBe("**macOS**\n\nUse brew\n\n**Linux**\n\nUse apt");
});

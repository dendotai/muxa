import { DocsLayout } from "fumadocs-ui/layouts/spacious";
import { DocsPage } from "fumadocs-ui/layouts/spacious/page";
import { beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Actions, ThemeSwitch } from "./layout-slots";
import { useMDXComponents as mdxComponents } from "./mdx";
import { NotFound } from "./not-found";
import { render, renderInPage } from "./render.fixture";

const {
  code: Code,
  InSimulator,
  InSimulatorHeader,
  OptionsTable,
  PackageManagerCode,
  PackageManagerTabs,
  Tab,
  Tabs,
} = mdxComponents();

beforeEach(() => page.viewport(1280, 900));

const Own = () => null;

const Commands = () => (
  <>
    <PackageManagerTabs>
      <Tab value="Bun" commandOf="bun">
        bun add x
      </Tab>
      <Tab value="pnpm" commandOf="pnpm">
        pnpm add x
      </Tab>
      <Tab value="npm" commandOf="npm">
        npm install x
      </Tab>
      <Tab value="Yarn" commandOf="yarn">
        yarn add x
      </Tab>
    </PackageManagerTabs>
    <PackageManagerCode
      bun="bun run dev"
      pnpm="pnpm run dev"
      npm="npm run dev"
      yarn="yarn run dev"
    />
  </>
);
const Page = () => (
  <DocsLayout
    tree={{ name: "docs", children: [] }}
    slots={{ actions: Actions, themeSwitch: ThemeSwitch }}
  >
    <DocsPage>
      <Commands />
    </DocsPage>
  </DocsLayout>
);

test("a component of the page wins over the docs' own", () => {
  expect(mdxComponents({ code: Own }).code).toBe(Own);
});

describe("code in a sentence", () => {
  const lines = (element: Element) => element.getClientRects().length;

  test("moves to the next line whole when it is short, and breaks when it is long", async () => {
    const long = "muxa -s backend dev -s frontend dev --dep backend";
    render(
      <p>
        <Code>muxa logs web</Code> <Code className="own">{long}</Code>
      </p>,
      { width: 60 },
    );
    await expect.element(page.getByText("muxa logs web")).toBeVisible();
    expect(lines(page.getByText("muxa logs web").element())).toBe(1);
    expect(lines(page.getByText(long).element())).toBeGreaterThan(1);
    await expect.element(page.getByText(long)).toHaveClass("own");
  });

  test("keeps the coloured words of a code block, which breaks as the block does", async () => {
    render(
      <Code className="block">
        <span>npm</span> run dev
      </Code>,
    );
    const word = page.getByText("npm", { exact: true });
    await expect.element(word).toBeVisible();
    expect(word.element().parentElement?.className).toBe("block");
  });
});

test("the column In the simulator has a check mark, or a No that only a screen reader says", async () => {
  render(
    <>
      <InSimulatorHeader />
      <InSimulator has />
      <InSimulator />
    </>,
  );
  await expect.element(page.getByRole("img", { name: "Yes" })).toBeVisible();
  expect(page.getByText("No", { exact: true }).element().getBoundingClientRect().width).toBe(1);
  await expect
    .element(page.getByRole("link", { name: "In the simulator" }))
    .toHaveAttribute("href", "#simulator");
});

test("the options table has a row for each option of its group, which links to its details", async () => {
  render(
    <>
      <OptionsTable group="other" />
      <OptionsTable group="of-process" />
    </>,
  );
  const help = page.getByRole("link", { name: "-h, --help" });
  await expect.element(help).toHaveAttribute("href", "#help");
  await expect.element(page.getByRole("link", { name: "--dry-run" })).toBeVisible();
  await expect.element(page.getByText("<check>")).toBeVisible();
  expect(page.getByRole("link", { name: "--script" }).elements()).toEqual([]);
});

describe("the package manager", () => {
  test("picked in the top bar shows its commands, in a block and in a sentence", async () => {
    renderInPage(<Page />);
    await expect.element(page.getByText("bun add x", { exact: true })).toBeVisible();
    await expect.element(page.getByText("pnpm add x")).not.toBeVisible();

    await userEvent.click(page.getByRole("tab", { name: "pnpm" }).first());

    await expect.element(page.getByText("pnpm add x")).toBeVisible();
    await expect.element(page.getByText("pnpm run dev")).toBeVisible();
    await expect.element(page.getByText("bun add x", { exact: true })).not.toBeVisible();
    await expect.element(page.getByText("bun run dev", { exact: true })).not.toBeVisible();
  });

  test("picked in the drawer of a phone shows its commands, beside the light and dark toggle", async () => {
    await page.viewport(390, 844);
    renderInPage(<Page />, { width: 390 });
    await userEvent.click(page.getByRole("button", { name: "Open Sidebar" }).first());
    const select = page.getByRole("combobox", { name: "Package manager" });
    await expect.element(select).toHaveValue("bun");
    await expect.element(page.getByRole("button", { name: /theme/i })).toBeVisible();

    await userEvent.selectOptions(select, "yarn");

    await expect.element(page.getByText("yarn add x")).toBeVisible();
    await expect.element(page.getByText("bun add x", { exact: true })).not.toBeVisible();
  });
});

test("tabs of the page's own keep their tab row, and a tab opens on a click", async () => {
  renderInPage(
    <Tabs items={["macOS", "Linux"]}>
      <Tab value="macOS">Use brew</Tab>
      <Tab value="Linux">Use apt</Tab>
    </Tabs>,
  );
  await expect.element(page.getByText("Use brew")).toBeVisible();
  await userEvent.click(page.getByRole("tab", { name: "Linux" }));
  await expect.element(page.getByText("Use apt")).toBeVisible();
});

test("an unknown address says so, under the name of the docs", async () => {
  renderInPage(<NotFound />);
  await expect.element(page.getByText(/not found/i).first()).toBeVisible();
  await expect.element(page.getByText("muxa", { exact: true }).first()).toBeVisible();
});

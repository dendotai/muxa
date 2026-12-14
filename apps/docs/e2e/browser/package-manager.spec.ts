import { expect, type Page, test } from "playwright/test";
import { basePath } from "../../base-path";

const origin = process.env.BROWSER_E2E_ORIGIN;
const url = (path: string) => `${origin}${basePath}${path}`;

const packageManagerSwitch = (page: Page) => page.getByRole("tablist", { name: "Package manager" });
// The page's first command block; a package-manager tab set shows only the picked manager's command
const firstCommand = (page: Page) => page.locator("#nd-page pre:visible").first();

// A click before React attaches its handler is lost, so the tab is clicked until the page holds the pick
async function pickPackageManager(page: Page, tab: string, value: string) {
  await expect(async () => {
    await packageManagerSwitch(page).getByRole("tab", { name: tab }).click();
    await expect(page.locator("html")).toHaveAttribute("data-package-manager", value, {
      timeout: 500,
    });
  }).toPass();
}

test("the package-manager switch picks the command of every tab set, on this page and the next", async ({
  page,
}) => {
  await page.goto(url("/guides/installation"));
  await expect(packageManagerSwitch(page).getByRole("tab", { name: "Bun" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(firstCommand(page)).toContainText("bun add -g @den-ai/muxa");

  await pickPackageManager(page, "pnpm", "pnpm");
  await expect(firstCommand(page)).toContainText("pnpm add -g @den-ai/muxa");

  await page.reload();
  await expect(firstCommand(page)).toContainText("pnpm add -g @den-ai/muxa");
  await expect(packageManagerSwitch(page).getByRole("tab", { name: "pnpm" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await page.goto(url("/tutorial"));
  await expect(firstCommand(page)).toContainText("pnpm add -g @den-ai/muxa");
});

// With no JavaScript loaded, only the script in <head> can show the pick
test("a reload shows the stored package manager before the page's code runs", async ({ page }) => {
  await page.goto(url("/guides/installation"));
  await pickPackageManager(page, "pnpm", "pnpm");
  await page.route("**/*.js", (route) => route.abort());
  await page.reload();
  await expect(firstCommand(page)).toContainText("pnpm add -g @den-ai/muxa");
  await expect(page.locator("#nd-page pre:visible", { hasText: "bun add" })).toHaveCount(0);
  // The picked tab is the one drawn raised, with a shadow
  await expect(packageManagerSwitch(page).locator('[data-pm-tab="bun"]')).toHaveCSS(
    "box-shadow",
    "none",
  );
  await expect(packageManagerSwitch(page).locator('[data-pm-tab="pnpm"]')).not.toHaveCSS(
    "box-shadow",
    "none",
  );
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the dropdown in the sidebar drawer picks the command", async ({ page }) => {
    await page.goto(url("/guides/installation"));
    const dropdown = page.getByRole("combobox", { name: "Package manager" });
    // As for a tab, a click before React attaches its handler is lost
    await expect(async () => {
      await page.getByRole("button", { name: "Open Sidebar" }).first().click();
      await expect(dropdown).toBeVisible({ timeout: 500 });
    }).toPass();
    await dropdown.selectOption("yarn");
    await expect(firstCommand(page)).toContainText("yarn global add @den-ai/muxa");
  });
});

import { expect, type Page, test } from "playwright/test";
import { basePath } from "../../base-path";
import { contentPages as pages } from "../../content-pages";

const origin = process.env.BROWSER_E2E_ORIGIN;
const url = (path: string) => `${origin}${basePath}${path}`;

const sidebarLinks = (page: Page) => page.locator("aside a");

// A hydration mismatch only logs to the console, and the page still shows the server's HTML
function recordErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

for (const { url: path, title } of pages) {
  test(`${basePath}${path} hydrates with no error, and its sidebar lists every page`, async ({
    page,
  }) => {
    const errors = recordErrors(page);
    await page.goto(url(path), { waitUntil: "networkidle" });
    await expect(page).toHaveTitle(`${title} | muxa`);
    for (const each of pages) {
      await expect(sidebarLinks(page).filter({ hasText: each.title }).first()).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}

test("a click in the sidebar opens the page with its title and its sidebar", async ({ page }) => {
  const errors = recordErrors(page);
  const target = pages.find(({ url: path }) => path !== "/");
  if (!target) throw new Error("the docs have no page besides the Introduction");
  await page.goto(url("/"), { waitUntil: "networkidle" });
  await sidebarLinks(page).filter({ hasText: target.title }).first().click();
  await expect(page).toHaveURL(url(target.url));
  await expect(page).toHaveTitle(`${target.title} | muxa`);
  await expect(page.locator("#nd-page h1")).toBeVisible();
  for (const each of pages) {
    await expect(sidebarLinks(page).filter({ hasText: each.title }).first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

// A preload that names another file than the stylesheet downloads the font twice
test("a page preloads the Inter file its stylesheet uses, and downloads it once", async ({
  page,
}) => {
  const fonts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "font") fonts.push(new URL(request.url()).pathname);
  });
  await page.goto(url("/"), { waitUntil: "networkidle" });
  const preloaded = await page.locator('link[rel="preload"][as="font"]').getAttribute("href");
  expect(preloaded).toContain(`${basePath}/assets/inter-latin-wght-normal`);
  expect(fonts.filter((path) => path.includes("inter-latin-wght-normal"))).toEqual([preloaded]);
  expect(await page.evaluate(() => document.fonts.check('16px "Inter Variable"'))).toBe(true);
});

test("every enabled button shows the pointer cursor", async ({ page }) => {
  await page.goto(url("/"), { waitUntil: "networkidle" });
  const arrows = await page
    .locator("button:visible:not(:disabled)")
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => getComputedStyle(button).cursor !== "pointer")
        .map((button) => button.getAttribute("aria-label") ?? button.textContent?.trim()),
    );
  expect(arrows).toEqual([]);
});

test("no page is wider than a phone's screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const wide: string[] = [];
  for (const { url: path } of pages) {
    await page.goto(url(path), { waitUntil: "networkidle" });
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    if (width > 375) wide.push(`${path}: ${width} px`);
  }
  expect(wide).toEqual([]);
});

// A break at a space or a hyphen cuts the box of `128 + N` or `--version` in two
for (const width of [375, 800, 1280]) {
  test(`no line breaks inside short code at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const broken: string[] = [];
    for (const { url: path } of pages) {
      await page.goto(url(path));
      const texts = await page.locator("#nd-page :not(pre) > code").evaluateAll((codes) =>
        codes
          .filter((code) => (code.textContent ?? "").length <= 30)
          .filter((code) => code.getClientRects().length > 1)
          .map((code) => code.textContent),
      );
      for (const text of texts) broken.push(`${path}: ${text}`);
    }
    expect(broken).toEqual([]);
  });
}

test("every table fits a laptop's screen with no scroll", async ({ page }) => {
  const wide: string[] = [];
  for (const { url: path } of pages) {
    await page.goto(url(path));
    const headers = await page
      .locator("#nd-page table")
      .evaluateAll((tables) =>
        tables
          .filter((table) => table.scrollWidth > (table.parentElement?.clientWidth ?? 0))
          .map((table) => table.querySelector("tr")?.textContent),
      );
    for (const header of headers) wide.push(`${path}: ${header}`);
  }
  expect(wide).toEqual([]);
});

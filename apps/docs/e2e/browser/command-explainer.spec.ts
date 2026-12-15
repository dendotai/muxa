import { expect, type Page, test } from "playwright/test";
import { basePath } from "../../base-path";

const meaning = (page: Page, text: string) =>
  page.locator(".word-rows:visible .word-text", { hasText: text });

test("the command box dims the other words under the pointer, not at the typing cursor", async ({
  page,
}) => {
  await page.goto(`${process.env.BROWSER_E2E_ORIGIN}${basePath}/guides/start-order`, {
    waitUntil: "networkidle",
  });
  const readyCheck = meaning(page, "Ready when port 5432 answers");
  const waitsFor = meaning(page, "The tab it waits for");

  // A hover dims the rest, which also shows that the page's code runs
  await readyCheck.hover();
  await expect(waitsFor).toHaveCSS("opacity", "0.3");
  await page.mouse.move(0, 0);
  await expect(waitsFor).toHaveCSS("opacity", "1");

  await page.getByLabel("A muxa command to explain").focus();
  // Into the word after `muxa`; `End` moves no cursor on macOS
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  // Longer than the 120 ms in which the words dim
  await page.waitForTimeout(300);
  await expect(waitsFor).toHaveCSS("opacity", "1");
  await expect(readyCheck).toHaveCSS("opacity", "1");
});

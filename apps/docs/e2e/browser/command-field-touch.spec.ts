import { expect, test } from "playwright/test";
import { basePath } from "../../base-path";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("on a touch screen the command field's text is 16px, so Safari does not zoom in, and lies on the coloured words", async ({
  page,
}) => {
  await page.goto(`${process.env.BROWSER_E2E_ORIGIN}${basePath}/guides/start-order`, {
    waitUntil: "networkidle",
  });
  const field = page.getByLabel("A muxa command to explain");
  const words = page.locator(".command-words");

  const fontSize = await field.evaluate((element) =>
    parseFloat(getComputedStyle(element).fontSize),
  );
  expect(fontSize).toBeGreaterThanOrEqual(16);

  const expectSameBox = async () => {
    const fieldBox = await field.boundingBox();
    const wordsBox = await words.boundingBox();
    if (!fieldBox || !wordsBox) throw new Error("the command field is not on the page");
    for (const side of ["x", "y", "width", "height"] as const)
      expect(Math.abs(fieldBox[side] - wordsBox[side]), side).toBeLessThanOrEqual(1);
    return fieldBox;
  };
  const twoLines = await expectSameBox();

  // The field's own text has no box to read, so a press on the first character of each coloured word shows where the field has that character
  await field.scrollIntoViewIfNeeded();
  const starts = await words.locator(".word").evaluateAll((elements) => {
    let end = 0;
    return elements.map((element) => {
      const typed = element.textContent ?? "";
      end += element.parentElement?.textContent?.length ?? 0;
      const { left, top, height } = element.getClientRects()[0] as DOMRect;
      return { typed, offset: end - typed.length, x: left + 2, y: top + height / 2 };
    });
  });
  for (const { typed, offset, x, y } of starts) {
    await page.mouse.click(x, y);
    const cursor = await field.evaluate(
      (element) => (element as HTMLTextAreaElement).selectionStart,
    );
    expect(cursor, `the cursor after a press on "${typed}"`).toBe(offset);
  }

  // The field's line is taller than the words' line, which one line shows and two hide
  await field.fill("muxa -s web dev");
  await expect(words).toHaveText("muxa -s web dev");
  const oneLine = await expectSameBox();
  expect(oneLine.height).toBeCloseTo(twoLines.height / 2, 0);
});

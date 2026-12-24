import { beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { CommandExplainer } from "./command-explainer";
import { render } from "./render.fixture";

beforeEach(() => page.viewport(1280, 900));

const field = page.getByLabelText("A muxa command to explain");
const START = "muxa -c 'npm run dev' web --ready tcp:3000";
/** The text on screen that says this, in the figure that fits the box */
const meaning = (box: HTMLElement, text: string) => {
  const found = [...box.querySelectorAll<HTMLElement>(".word-text")].find(
    (element) => element.checkVisibility() && element.textContent?.includes(text),
  );
  if (!found) throw new Error(`no text "${text}" in ${box.textContent}`);
  return found;
};
const opacity = (element: Element) => getComputedStyle(element).opacity;
/** The place of a word of the command, which lies under the field */
const wordAt = (box: HTMLElement, typed: string) => {
  const word = [...box.querySelectorAll(".command-words .word")].find(
    (element) => element.textContent === typed,
  );
  if (!word) throw new Error(`no word ${typed}`);
  const { left, top, width, height } = word.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
};
/** Moves the mouse over this place of the field */
const pointAt = async ({ x, y }: { x: number; y: number }) => {
  const { left, top } = field.element().getBoundingClientRect();
  await userEvent.hover(field, { position: { x: x - left, y: y - top } });
};

describe("the command", () => {
  test("says the tabs it starts, and follows the reader's edits", async () => {
    render(<CommandExplainer command="muxa 'npm test'" />);
    await expect.element(page.getByText("Starts 1 process: npm test")).toBeVisible();
    await userEvent.fill(field, "muxa -c 'npm test' tests -c 'npm run dev' web");
    await expect.element(page.getByText("Starts 2 processes: tests, web")).toBeVisible();
  });

  test("stays one line on Enter and on a paste of two lines", async () => {
    render(<CommandExplainer command="muxa a" />);
    await userEvent.click(field);
    await userEvent.keyboard("{Enter}b");
    await expect
      .poll(() => (field.element() as HTMLTextAreaElement).value)
      .toMatch(/^(?=.*b)[muxa b]{7}$/);
    await userEvent.fill(field, "muxa a\n\nb");
    await expect.element(field).toHaveValue("muxa a b");
  });

  test("shows muxa's own error, and no tabs", async () => {
    const box = render(<CommandExplainer command="muxa --nope" />);
    await expect.element(page.getByText("Error: Unknown option '--nope'")).toBeVisible();
    expect(box.textContent).not.toContain("Starts");
  });

  test("says what a command does that starts nothing", async () => {
    const box = render(<CommandExplainer command="muxa logs web" />);
    await expect.element(page.getByText("Prints the output of web.")).toBeVisible();
    expect(box.textContent).not.toContain("Starts");
  });
});

describe("the pointer", () => {
  test("over a word of the command dims the other words until it leaves", async () => {
    const box = render(<CommandExplainer command={START} />);
    await expect.element(field).toBeVisible();
    const ready = meaning(box, "3000");
    const [other] = [...box.querySelectorAll(".word-text")].filter(
      (element) => element.checkVisibility() && element !== ready,
    );
    if (!other) throw new Error("no other text");

    await pointAt(wordAt(box, "tcp:3000"));
    await expect.poll(() => opacity(other)).toBe("0.3");
    expect(opacity(ready)).toBe("1");

    // The end of the field, where no word is
    const { right, top, height } = field.element().getBoundingClientRect();
    await pointAt({ x: right - 2, y: top + height / 2 });
    await expect.poll(() => opacity(other)).toBe("1");

    await pointAt(wordAt(box, "tcp:3000"));
    await expect.poll(() => opacity(other)).toBe("0.3");
    await userEvent.unhover(field);
    await expect.poll(() => opacity(other)).toBe("1");
  });

  test("over a text of the figure dims the others until it leaves", async () => {
    const box = render(<CommandExplainer command={START} />);
    await expect.element(field).toBeVisible();
    const ready = meaning(box, "3000");
    const [other] = [...box.querySelectorAll(".word-text")].filter(
      (element) => element.checkVisibility() && element !== ready,
    );
    if (!other) throw new Error("no other text");
    await userEvent.hover(ready);
    await expect.poll(() => opacity(other)).toBe("0.3");
    await userEvent.unhover(ready);
    await expect.poll(() => opacity(other)).toBe("1");
  });

  test("over a line of the list, which a narrow box shows in place of the figure, does the same", async () => {
    const box = render(<CommandExplainer command={START} />, { width: 300 });
    const items = page.getByRole("listitem");
    await expect.element(items.first()).toBeVisible();
    const last = items.elements().at(-1) as HTMLElement;
    await userEvent.hover(items.first());
    await expect.poll(() => opacity(last)).toBe("0.3");
    await userEvent.unhover(items.first());
    await expect.poll(() => opacity(last)).toBe("1");
    expect(box.querySelector(".word-row")?.checkVisibility()).toBe(false);
  });
});

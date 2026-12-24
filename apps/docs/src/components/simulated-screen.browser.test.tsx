import { useLayoutEffect, useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "./render.fixture";
import { SimulatedScreen } from "./simulated-screen";

beforeEach(() => page.viewport(1280, 900));

const rowsOf = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(".screen-row")].map((row) => row.textContent ?? "");
const screenText = (box: HTMLElement) => rowsOf(box).join("\n");
const screenOf = (box: HTMLElement) => box.querySelector(".muxa-screen") as HTMLElement;

/** The screen, once it has the size of its panel */
async function drawn(options?: { width?: number }) {
  const box = render(<SimulatedScreen />, options);
  await expect.poll(() => box.querySelector(".screen-row")).not.toBeNull();
  await expect.element(page.getByRole("application")).toBeVisible();
  return box;
}

/** The middle of the cell where `text` starts */
function placeOf(box: HTMLElement, text: string) {
  const rows = rowsOf(box);
  const row = rows.findIndex((each) => each.includes(text));
  if (row < 0) throw new Error(`no "${text}" on the screen:\n${screenText(box)}`);
  const line = rows[row] as string;
  const { left, top, width, height } = (
    box.querySelectorAll(".screen-row")[row] as HTMLElement
  ).getBoundingClientRect();
  const cell = width / line.length;
  return { x: left + (line.indexOf(text) + 0.5) * cell, y: top + height / 2, cell, height };
}

const pointer = (
  target: Element,
  type: string,
  { x, y }: { x: number; y: number },
  init: PointerEventInit = {},
) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      clientX: x,
      clientY: y,
      ...init,
    }),
  );
const wheel = (target: Element, { x, y }: { x: number; y: number }, init: WheelEventInit) => {
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    ...init,
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
};
test("fills its panel, and draws again when the panel gets another width", async () => {
  const box = await drawn({ width: 1200 });
  const wide = await vi.waitFor(() => {
    const [row = ""] = rowsOf(box);
    expect(row.length).toBeGreaterThan(80);
    return row.length;
  });
  box.style.width = "500px";
  await expect.poll(() => rowsOf(box)[0]?.length).toBeLessThan(wide);
});

test("keeps its size while it is not on screen, as in a closed tab", async () => {
  const box = await drawn();
  const [before] = rowsOf(box);
  box.style.display = "none";
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(rowsOf(box)[0]).toBe(before);
});

test("keeps its size while a cell has no width", async () => {
  const box = await drawn({ width: 1200 });
  const [before] = rowsOf(box);
  (box.querySelector(".screen-cell-measure") as HTMLElement).style.display = "none";
  box.style.width = "900px";
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(rowsOf(box)[0]).toBe(before);
});

/** Its clean-up runs once React has let go of the elements before it, and before their effects end */
function AtDrop({ whileDropped }: { whileDropped: () => void }) {
  useLayoutEffect(() => whileDropped, [whileDropped]);
  return null;
}

function DroppableScreen({ whileDropped }: { whileDropped: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(false)}>
        Drop
      </button>
      {open && <SimulatedScreen />}
      {open && <AtDrop whileDropped={whileDropped} />}
    </>
  );
}

test("takes a new size, the wheel and a finger with no error while the page drops it", async () => {
  let resized = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class extends ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        super(callback);
        resized = () => callback([], this);
      }
    },
  );
  const errors: unknown[] = [];
  const onError = (event: ErrorEvent) => {
    event.preventDefault();
    errors.push(event.message);
  };
  window.addEventListener("error", onError);
  const whileDropped = vi.fn();
  const box = render(<DroppableScreen whileDropped={whileDropped} />);
  await expect.poll(() => rowsOf(box).length).toBeGreaterThan(0);
  const target = screenOf(box);
  const { x, y } = placeOf(box, "GET /api/cart");
  const finger = (type: string, clientY: number) => {
    const touches = [new Touch({ identifier: 0, target, clientX: x, clientY })];
    target.dispatchEvent(new TouchEvent(type, { touches, cancelable: true }));
  };
  finger("touchstart", y);
  whileDropped.mockImplementation(() => {
    try {
      resized();
    } catch (error) {
      errors.push(error);
    }
    wheel(target, { x, y }, { deltaY: -100 });
    finger("touchmove", y + 100);
    finger("touchstart", y);
  });
  await userEvent.click(page.getByRole("button", { name: "Drop" }));
  await expect.poll(() => whileDropped.mock.calls.length).toBe(1);
  window.removeEventListener("error", onError);
  vi.unstubAllGlobals();
  expect(errors).toEqual([]);
});

describe("a key", () => {
  test("goes to the screen that has the focus, and the page does not scroll with it", async () => {
    const box = await drawn();
    screenOf(box).focus();
    await userEvent.keyboard("j");
    await expect.poll(() => screenText(box)).toContain("VITE");

    const up = new KeyboardEvent("keydown", { key: "k", bubbles: true, cancelable: true });
    screenOf(box).dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    await expect.poll(() => screenText(box)).not.toContain("VITE");
  });

  test.each([
    ["the screen does not have", { key: "F5" }],
    ["changes nothing, as Page Down at the end of the output", { key: "PageDown" }],
    ["is a shortcut of the browser", { key: "x", metaKey: true }],
  ])("stays the browser's when it is one that %s", async (_, init) => {
    const box = await drawn();
    const before = screenText(box);
    const event = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
    screenOf(box).dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(screenText(box)).toBe(before);
  });
});

describe("a click", () => {
  test("on a process shows its output, and on a border does nothing", async () => {
    const box = await drawn();
    const click = (text: string) => {
      const { x, y } = placeOf(box, text);
      const init = { bubbles: true, clientX: x, clientY: y };
      screenOf(box).dispatchEvent(new MouseEvent("click", init));
    };
    click("web:dev");
    await expect.poll(() => screenText(box)).toContain("VITE");
    const before = screenText(box);
    click("└");
    expect(screenText(box)).toBe(before);
  });

  test("on a key of the help line does what the key does, and leaves the keyboard to the screen", async () => {
    const box = await drawn();
    await userEvent.click(page.getByRole("button", { name: "Next (j)" }));
    await expect.poll(() => screenText(box)).toContain("VITE");
    expect(document.activeElement).toBe(screenOf(box));
  });
});

describe("a drag of the mouse over the output", () => {
  // The browser captures only a pointer it made itself
  beforeEach(() => {
    vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => {});
    return () => vi.restoreAllMocks();
  });

  /** Selects `text` with the mouse, from its first cell to its last */
  function select(box: HTMLElement, text: string) {
    const from = placeOf(box, text);
    const to = { x: from.x + (text.length - 1) * from.cell, y: from.y };
    pointer(screenOf(box), "pointerdown", from);
    pointer(screenOf(box), "pointermove", from);
    pointer(screenOf(box), "pointermove", to);
    pointer(screenOf(box), "pointerup", to);
    return to;
  }

  test.each([
    ["the clipboard takes it", async () => {}],
    ["the browser refuses the clipboard", () => Promise.reject(new Error("denied"))],
  ])("selects text that a key copies, also when %s", async (_, answer) => {
    const write = vi.spyOn(navigator.clipboard, "writeText").mockImplementation(answer);
    const box = await drawn();
    select(box, "GET /api/cart");
    await expect.poll(() => screenText(box)).toContain("Copy selected text");
    screenOf(box).focus();
    await userEvent.keyboard("c");
    expect(write.mock.calls).toEqual([["GET /api/cart"]]);
    await expect.poll(() => screenText(box)).not.toContain("Copy selected text");
  });

  test("is no click on the process where it ends", async () => {
    const box = await drawn();
    const web = placeOf(box, "web:dev");
    pointer(screenOf(box), "pointerdown", placeOf(box, "GET /api/cart"));
    pointer(screenOf(box), "pointermove", web);
    pointer(screenOf(box), "pointerup", web);
    pointer(screenOf(box), "click", web);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screenText(box)).not.toContain("VITE");
  });

  test("that rests on the top row scrolls to the older output", async () => {
    const box = await drawn();
    expect(screenText(box)).not.toContain("tsx watch");
    const first = placeOf(box, "ready  api");
    pointer(screenOf(box), "pointerdown", placeOf(box, "GET /api/cart"));
    // A press that rests selects and scrolls nothing
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(screenText(box)).not.toContain("tsx watch");
    pointer(screenOf(box), "pointermove", first);
    await expect.poll(() => screenText(box)).toContain("tsx watch");
    pointer(screenOf(box), "pointerup", first);
  });

  test.each([
    ["a finger", { pointerType: "touch" }],
    ["the right button", { button: 2 }],
  ])("does not start with %s", async (_, init) => {
    const box = await drawn();
    const from = placeOf(box, "GET /api/cart");
    pointer(screenOf(box), "pointerdown", from, init);
    pointer(screenOf(box), "pointermove", { x: from.x + 5 * from.cell, y: from.y }, init);
    pointer(screenOf(box), "pointerup", from, init);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screenText(box)).not.toContain("Copy selected text");
  });

  test("does not start on the process list or on a key of the help line", async () => {
    const box = await drawn();
    const output = placeOf(box, "GET /api/cart");
    const button = page.getByRole("button", { name: "Next (j)" }).element();
    for (const [target, place] of [
      [screenOf(box), placeOf(box, "web:dev")],
      [button, placeOf(box, "j: Next")],
    ] as const) {
      pointer(target, "pointerdown", place);
      pointer(screenOf(box), "pointermove", output);
      pointer(screenOf(box), "pointerup", output);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screenText(box)).not.toContain("Copy selected text");
  });
});

describe("the wheel", () => {
  test("over the output scrolls it a row for each 20 pixels, and the page only at the end", async () => {
    const box = await drawn();
    const output = placeOf(box, "GET /api/cart");
    expect(wheel(screenOf(box), output, { deltaY: 100 })).toBe(false);

    expect(wheel(screenOf(box), output, { deltaY: -12 })).toBe(true);
    expect(rowsOf(box)[1]).toContain("ready  api");
    expect(wheel(screenOf(box), output, { deltaY: -12 })).toBe(true);
    await expect.poll(() => rowsOf(box)[2]).toContain("ready  api");
  });

  test.each([
    ["a zoom of the page", { deltaY: -100, ctrlKey: true }, "GET /api/cart"],
    ["a sideways scroll", { deltaX: 100 }, "GET /api/cart"],
    ["a scroll over the process list", { deltaY: -100 }, "web:dev"],
  ])("leaves %s to the browser", async (_, init, place) => {
    const box = await drawn();
    expect(wheel(screenOf(box), placeOf(box, place), init)).toBe(false);
  });
});

describe("a finger", () => {
  type Place = { x: number; y: number };
  const touch = (box: HTMLElement, type: string, places: Place[], cancelable = true) => {
    const target = screenOf(box);
    const touches = places.map(
      ({ x, y }, identifier) => new Touch({ identifier, target, clientX: x, clientY: y }),
    );
    const event = new TouchEvent(type, { touches, bubbles: true, cancelable });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };

  test("that drags over the output scrolls it a row for each row it moves, and the page only at the end", async () => {
    const box = await drawn();
    const from = placeOf(box, "GET /api/cart");
    const down = (rows: number) => ({ x: from.x, y: from.y + rows * from.height });
    touch(box, "touchstart", [from]);
    // Up, toward newer output than there is
    expect(touch(box, "touchmove", [down(-1)])).toBe(false);

    expect(touch(box, "touchmove", [down(-0.6)])).toBe(true);
    expect(rowsOf(box)[1]).toContain("ready  api");
    expect(touch(box, "touchmove", [down(0.1)])).toBe(true);
    await expect.poll(() => rowsOf(box)[2]).toContain("ready  api");
    // The browser scrolls already, and takes no refusal
    expect(touch(box, "touchmove", [down(1.2)], false)).toBe(false);
    await expect.poll(() => rowsOf(box)[3]).toContain("ready  api");
  });

  test("scrolls nothing from the process list, nor with a second finger beside it", async () => {
    const box = await drawn();
    const list = placeOf(box, "web:dev");
    const output = placeOf(box, "GET /api/cart");
    const lower = { x: output.x, y: output.y + 5 * output.height };
    for (const start of [[list], [output, lower]]) {
      touch(box, "touchstart", start);
      expect(touch(box, "touchmove", [lower])).toBe(false);
    }
    expect(rowsOf(box)[1]).toContain("ready  api");
  });
});

test("the box with the keys is lit only while the screen has the focus", async () => {
  const box = await drawn();
  const colors = () =>
    [...box.querySelectorAll<HTMLElement>(".screen-row span")].map(({ style }) => style.color);
  const before = colors();
  screenOf(box).focus();
  await expect.poll(colors).not.toEqual(before);
  screenOf(box).blur();
  await expect.poll(colors).toEqual(before);
});

import { describe, expect, it } from "vitest";
import { asked, entered, left, noWholeScreen } from "./whole-screen";

describe("the window as the whole screen", () => {
  it("puts the page's scroll back where it was at the press, after the page covered", () => {
    const covered = entered(asked(628), "page");
    expect(covered).toEqual({ by: "page", scrollBefore: 628 });
    expect(left(covered)).toEqual({ state: noWholeScreen, scrollTo: 628 });
  });

  it("puts it back after the browser's full screen too, whatever the page scrolled to meanwhile", () => {
    expect(left(entered(asked(628), "browser")).scrollTo).toBe(628);
  });

  it("keeps the scroll of the press when the browser answers after the page covered", () => {
    const late = entered(entered(asked(628), "page"), "browser");
    expect(late).toEqual({ by: "browser", scrollBefore: 628 });
    expect(left(late).scrollTo).toBe(628);
  });

  it("moves no page for a window that never was the whole screen", () => {
    expect(left(noWholeScreen).scrollTo).toBeUndefined();
    expect(left(asked(628)).scrollTo).toBeUndefined();
  });
});

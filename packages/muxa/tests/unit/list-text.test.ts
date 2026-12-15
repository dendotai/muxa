import { describe, expect, it } from "vitest";
import { listText } from "@/list-text";

describe("listText", () => {
  it.each([
    [["web"], "web"],
    [["web", "api"], "web and api"],
    [["web", "api", "db"], "web, api and db"],
  ])("joins %p as %p", (items, text) => {
    expect(listText(items)).toBe(text);
  });
});

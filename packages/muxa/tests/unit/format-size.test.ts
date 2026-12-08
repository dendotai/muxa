import { describe, expect, it } from "vitest";
import { formatSize } from "@/utils";

describe("formatSize", () => {
  it.each([
    [0, "0 B"],
    [1023, "1023 B"],
    [1024, "1.0 KB"],
    [1048524, "1023.9 KB"],
    [1048525, "1.0 MB"],
    [1048575, "1.0 MB"],
    [1073741823, "1.0 GB"],
    [1024 ** 4 - 1, "1.0 TB"],
  ])("prints %p bytes as %p", (bytes, text) => {
    expect(formatSize(bytes)).toBe(text);
  });
});

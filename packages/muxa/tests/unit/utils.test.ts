import { describe, expect, it } from "vitest";
import { formatError, shellExitCode } from "@/utils";

describe("shellExitCode", () => {
  it.each([
    [3, null, 3],
    [null, 15, 143],
    // dekit gives neither for a process whose end it did not see
    [null, null, 0],
  ])("of code %s and signal %s is %s", (code, signal, exitCode) => {
    expect(shellExitCode(code, signal)).toBe(exitCode);
  });
});

describe("formatError", () => {
  it("gives the message of an error, and the text of anything else that was thrown", () => {
    expect(formatError(new Error("socket closed"))).toBe("socket closed");
    expect(formatError("socket closed")).toBe("socket closed");
  });
});

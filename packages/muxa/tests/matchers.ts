import { expect } from "vitest";

// The two string matchers the tests used under bun test, which Vitest lacks
expect.extend({
  toStartWith(received: unknown, prefix: string) {
    return {
      pass: typeof received === "string" && received.startsWith(prefix),
      message: () =>
        `expected ${this.utils.printReceived(received)}${this.isNot ? " not" : ""} to start with ${this.utils.printExpected(prefix)}`,
    };
  },
  toEndWith(received: unknown, suffix: string) {
    return {
      pass: typeof received === "string" && received.endsWith(suffix),
      message: () =>
        `expected ${this.utils.printReceived(received)}${this.isNot ? " not" : ""} to end with ${this.utils.printExpected(suffix)}`,
    };
  },
});

declare module "vitest" {
  interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown> {
    toStartWith(prefix: string): R;
    toEndWith(suffix: string): R;
  }
}

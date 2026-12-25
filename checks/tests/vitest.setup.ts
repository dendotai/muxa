import { afterAll, afterEach, inject } from "vitest";

declare module "vitest" {
  export interface ProvidedContext {
    expectedWarnings: string[];
  }
}

const expected = inject("expectedWarnings");
let unexpected: string[] = [];
// CI shows colours, so a library writes colour codes between the words of its line there.
const COLOURS = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

// Not `instanceof Error`: an error of jsdom or of the edge runtime is no `Error` of this file.
const textOf = (value: unknown) =>
  typeof value === "object" && value !== null && "message" in value
    ? String(value.message)
    : typeof value === "string"
      ? value
      : Object.prototype.toString.call(value);

// The files of a worker that shares its modules (`isolate: false`) share one console too, and Vitest runs this file again for each, so the console's own methods are kept for the next file.
const store = globalThis as { ownConsole?: Pick<Console, "warn" | "error"> };
store.ownConsole ??= { warn: console.warn, error: console.error };
const own = store.ownConsole;

for (const method of ["warn", "error"] as const) {
  const print = own[method];
  console[method] = (...values: unknown[]) => {
    print(...values);
    const line = values.map(textOf).join(" ").replace(COLOURS, "");
    if (!expected.some((text) => line.includes(text)))
      unexpected.push(`console.${method}: ${line}`);
  };
}

function failOnUnexpectedWarnings() {
  if (unexpected.length === 0) return;
  const lines = unexpected;
  unexpected = [];
  throw new Error(
    `The test printed a warning that nothing expects. Fix its cause, or say that it is expected (checks/tests/README.md, "A warning in a test"):\n${lines.join("\n")}`,
  );
}

afterEach(failOnUnexpectedWarnings);
// What a file prints while it loads, or after its last test.
afterAll(failOnUnexpectedWarnings);

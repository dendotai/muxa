import { describe, expect, it } from "vitest";
import { dependencyError } from "@/wait-order";

const process = (typed: string, deps: string[] = [], label = typed) => ({ typed, deps, label });

describe("dependencyError", () => {
  it("is undefined when each --dep names one process and none waits on itself through others", () => {
    expect(dependencyError([process("db"), process("api", ["db"]), process("web", ["api"])])).toBe(
      undefined,
    );
  });

  it("names a --dep that no process has, with the names there are", () => {
    expect(dependencyError([process("web", ["api"]), process("db")])).toBe(
      "No process 'api' to depend on. Processes: web and db",
    );
  });

  it("names a --dep that two processes have, by their labels", () => {
    expect(
      dependencyError([
        process("db", [], "docker compose up"),
        process("db", [], "postgres"),
        process("api", ["db"]),
      ]),
    ).toBe("More than one process 'db' to depend on: docker compose up and postgres");
  });

  it("names processes that wait on each other, and one that waits on itself", () => {
    expect(dependencyError([process("a", ["b"]), process("b", ["a"])])).toBe(
      "a and b wait on each other",
    );
    expect(dependencyError([process("a", ["a"])])).toBe("a waits on itself");
  });
});

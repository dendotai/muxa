import { describe, expect, it } from "vitest";
import { everyTick, noTicks, thingsToTry, ticksAfter, type VisitorDeed } from "./things-to-try";

const after = (...deeds: VisitorDeed[]) => deeds.reduce(ticksAfter, noTicks);

describe("the things to try", () => {
  it("are four, each with its own tick", () => {
    expect(thingsToTry.map(({ id }) => id)).toEqual(Object.keys(noTicks));
  });

  it("tick the database that runs again only after a request that found it stopped", () => {
    expect(after({ type: "database", runs: true })).toBe(noTicks);
    expect(after({ type: "request", databaseRuns: true })).toBe(noTicks);
    const stopped = after(
      { type: "database", runs: false },
      { type: "request", databaseRuns: false },
    );
    expect(stopped).toMatchObject({ "request-without-database": true, "restart-database": false });
    expect(ticksAfter(stopped, { type: "database", runs: true })["restart-database"]).toBe(true);
  });

  it("keep a tick, and return the same ticks for a deed that earns none", () => {
    const saved = after({ type: "shop-file-saved" });
    expect(ticksAfter(saved, { type: "shop-file-saved" })).toBe(saved);
    expect(saved["save-shop-file"]).toBe(true);
  });

  it("are all done after the four deeds, in any order", () => {
    const done = after(
      { type: "copied" },
      { type: "request", databaseRuns: false },
      { type: "database", runs: true },
      { type: "shop-file-saved" },
    );
    expect(everyTick(done)).toBe(true);
    expect(everyTick(after({ type: "copied" }))).toBe(false);
  });
});

import { startConfig } from "@tests/helpers/start-config";
import { describe, expect, it } from "vitest";

/** The variables muxa gives every process, from the dekit.yaml of a start */
const envOf = async (forceColor: string | undefined) =>
  (await startConfig(["-c", "echo 1"], { forceColor })).config?.defaults.env;

describe("FORCE_COLOR", () => {
  it.each([
    ["is not set", undefined],
    ["is empty", ""],
  ])("is 1 for every process when it %s", async (_, forceColor) => {
    expect((await envOf(forceColor))?.FORCE_COLOR).toBe("1");
  });

  it.each(["0", "2", "3"])(
    "is left to dekit's environment when it is %s, so each process gets the user's value",
    async (forceColor) => {
      expect(await envOf(forceColor)).not.toHaveProperty("FORCE_COLOR");
    },
  );
});

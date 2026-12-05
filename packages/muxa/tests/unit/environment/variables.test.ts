import { startConfig, startProcesses } from "@tests/helpers/start-config";
import { describe, expect, it } from "vitest";

describe("Environment variables", () => {
  it("gives every process MUXA_RUNNING=1, so a muxa inside one stops", async () => {
    const { config } = await startConfig(["-c", "echo test"]);
    expect(config?.defaults.env.MUXA_RUNNING).toBe("1");
  });

  it("sets no variable but MUXA_RUNNING and FORCE_COLOR, so dekit's environment reaches each process", async () => {
    const { config } = await startConfig(["-c", "echo test"], { forceColor: "0" });
    expect(config?.defaults.env).toEqual({ MUXA_RUNNING: "1" });
  });

  describe("in a command", () => {
    it.each([
      "FOO=bar echo $FOO",
      "FOO=bar BAZ=qux echo $FOO $BAZ",
      "MESSAGE='hello world' echo $MESSAGE",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell expansion in a muxa command, not a template literal
      "echo prefix_${TEST_VAR}_suffix",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell expansion in a muxa command, not a template literal
      "echo ${UNDEFINED_VAR:-default}",
      "echo \\$HOME",
    ])("keeps %s for the shell to expand", async (command) => {
      const result = await startProcesses(["-c", command]);
      expect(result.processes).toMatchObject([{ command }]);
    });

    it("runs a command with variables in sh -c", async () => {
      const { config } = await startConfig(["-c", "echo $USER && echo $HOME"]);
      expect(Object.values(config?.tasks ?? {})[0]?.cmd).toEqual([
        "sh",
        "-c",
        "echo $USER && echo $HOME",
      ]);
    });
  });
});

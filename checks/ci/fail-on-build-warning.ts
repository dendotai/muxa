import type { Plugin } from "vite";

/** Fails a Vite build that printed a warning, when `FAIL_ON_BUILD_WARNING` is set. Only the `build` job of `.github/workflows/test.yml` sets it, so a new warning stops a PR and never a deploy. */
export function failOnBuildWarning(): Plugin {
  return {
    name: "fail-on-build-warning",
    apply: (_, { command }) => command === "build" && Boolean(process.env.FAIL_ON_BUILD_WARNING),
    // Each environment has a logger of its own, and its last warning comes just before this hook.
    closeBundle: {
      order: "post",
      sequential: true,
      handler() {
        const { name, logger } = this.environment;
        if (!logger.hasWarned) return;
        this.error(
          `The ${name} build printed a warning, shown above. Fix its cause, or mute it with the reason beside it (checks/README.md, "A false alarm").`,
        );
      },
    },
  };
}

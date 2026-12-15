import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  defaultPackageManager,
  packageManagers,
  pickedPackageManagerAttribute,
  storedPackageManagerScript,
} from "./package-manager";

const appCss = readFileSync(join(import.meta.dirname, "../styles/app.css"), "utf8");

describe("app.css", () => {
  test.each(packageManagers.map(([value]) => value))(
    "shows the tab, the dropdown label and the commands of %s when it is the stored pick",
    (value) => {
      for (const part of ["data-pm-tab", "data-pm-label", "data-pm-panel"])
        expect(appCss).toContain(`:root[data-package-manager="${value}"] [${part}="${value}"]`);
    },
  );

  test("shows the default's dropdown label when no pick is stored", () => {
    expect(appCss).toContain(
      `:root:not([data-package-manager]) [data-pm-label="${defaultPackageManager}"]`,
    );
  });
});

describe("the script in <head>", () => {
  function run(stored: { session?: string; local?: string }) {
    const attributes = new Map<string, string>();
    const storage = (value?: string) => ({ getItem: () => value ?? null });
    new Function("sessionStorage", "localStorage", "document", storedPackageManagerScript)(
      storage(stored.session),
      storage(stored.local),
      { documentElement: { setAttribute: (name: string, v: string) => attributes.set(name, v) } },
    );
    return attributes.get(pickedPackageManagerAttribute);
  }

  test("sets the stored pick, this tab's session before the browser's", () => {
    expect(run({ local: "pnpm" })).toBe("pnpm");
    expect(run({ session: "yarn", local: "pnpm" })).toBe("yarn");
  });

  test("leaves a value outside the list to Fumadocs, since app.css would hide every command", () => {
    expect(run({ local: "deno" })).toBeUndefined();
    expect(run({})).toBeUndefined();
  });
});

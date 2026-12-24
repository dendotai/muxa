import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";

const MUXA_LICENSE = readFileSync(join(import.meta.dirname, "../LICENSE"), "utf8").trim();

/** Writes the licence file of a package whose bundle holds a file of each library, and gives the result */
function license(libraries, bundled = Object.keys(libraries)) {
  const dir = mkdtempSync(join(tmpdir(), "package-license-"));
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  write("dist/index.js", bundled.map((path) => `// ${path}/index.js\ncode();\n`).join(""));
  for (const [path, { files, ...manifest }] of Object.entries(libraries)) {
    write(join(path, "package.json"), JSON.stringify(manifest));
    for (const [file, text] of Object.entries(files)) write(join(path, file), text);
  }
  const { status, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "write-package-license.mjs"), dir],
    { encoding: "utf8" },
  );
  return {
    status,
    stderr,
    text: status === 0 ? readFileSync(join(dir, "LICENSE.md"), "utf8") : "",
  };
}

test("holds muxa's licence, then each bundled library once with its licence, by name", () => {
  const { text } = license(
    {
      "node_modules/zeta": {
        name: "zeta",
        license: "MIT",
        author: "Ada <ada@example.com> (https://example.com)",
        repository: "github:acme/zeta",
        files: { "LICENSE.md": "Zeta's terms\n\nAs is\n" },
      },
      "../../node_modules/.bun/y@1.0.0/node_modules/@acme/yaml": {
        name: "@acme/yaml",
        license: "ISC",
        author: { name: "Ada" },
        repository: { type: "git", url: "git+https://github.com/acme/yaml.git" },
        files: { LICENCE: "Yaml's terms" },
      },
      "node_modules/bare": { name: "bare", license: "MIT", files: { license: "Bare terms" } },
    },
    [
      "node_modules/zeta",
      "node_modules/zeta/lib",
      "../../node_modules/.bun/y@1.0.0/node_modules/@acme/yaml",
      "node_modules/bare",
      "src",
    ],
  );

  expect(text).toContain(`muxa is released under the MIT license:\n\n${MUXA_LICENSE}\n`);
  expect(text).toContain("code with the following licenses:\nISC, MIT\n");
  expect(text.slice(text.indexOf("## "))).toBe(
    `## @acme/yaml
License: ISC
By: Ada
Repository: https://github.com/acme/yaml

> Yaml's terms

---------------------------------------

## bare
License: MIT

> Bare terms

---------------------------------------

## zeta
License: MIT
By: Ada
Repository: https://github.com/acme/zeta

> Zeta's terms
>
> As is
`,
  );
});

test("stops when a bundled library has no licence file, whose text its licence asks for", () => {
  const { status, stderr } = license({
    "node_modules/bare": { name: "bare", license: "MIT", files: {} },
  });
  expect(status).not.toBe(0);
  expect(stderr).toContain("bare is in dist/index.js and has no licence file in ");
});

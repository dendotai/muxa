import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { expect, test } from "vitest";
import { writeProgram } from "../checks/tests/programs.mjs";

const { name, version } = JSON.parse(
  readFileSync(join(import.meta.dirname, "../packages/muxa/package.json"), "utf8"),
);

// An `npm` with no build and no registry: `pack` packs the test's package, and `install` unpacks that file and links its command.
const NPM = `#!/bin/sh
echo "npm's own output"
case "$1" in
  # With no copy of macOS file attributes, which the types check reads as files
  pack) COPYFILE_DISABLE=1 tar --format=ustar -czf "$3/packed.tgz" -C "$PACKAGE" package ;;
  install)
    for tarball; do :; done
    mkdir -p node_modules/.bin
    tar -xzf "$tarball" -C node_modules
    if [ -f node_modules/package/muxa ]; then ln -s ../package/muxa node_modules/.bin/muxa; fi ;;
esac
`;

/** Runs the check on a package with these files, and gives its exit code and output */
function check(files) {
  const dir = mkdtempSync(join(tmpdir(), "install-packed-"));
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text, { mode: 0o755 });
  };
  mkdirSync(join(dir, "bin"));
  writeProgram(join(dir, "bin/npm"), NPM);
  const manifest = {
    name,
    version,
    type: "module",
    exports: { "./parser": { types: "./parser.d.ts", default: "./parser.js" } },
  };
  const packed = {
    "package.json": JSON.stringify(manifest),
    "parser.js": "export const parse = () => 1;\n",
    "parser.d.ts": "export declare const parse: () => number;\n",
    muxa: `#!/bin/sh\necho ${version}\n`,
    ...files,
  };
  for (const [path, text] of Object.entries(packed)) {
    if (text !== undefined) write(join("package", path), text);
  }
  return spawnSync(process.execPath, [join(import.meta.dirname, "install-packed-package.mjs")], {
    encoding: "utf8",
    env: {
      ...process.env,
      PACKAGE: dir,
      PATH: [join(dir, "bin"), process.env.PATH].join(delimiter),
    },
  });
}

test("prints only the packed file, which the release publishes, once the installed muxa runs", () => {
  const { status, stdout, stderr } = check({});
  expect(status, stderr).toBe(0);
  expect(stdout).toMatch(/^\S+\/packed\.tgz\n$/);
  expect(stderr).toContain(`The installed ${name} runs and prints ${version}.`);
});

test.each([
  [
    "with no type file",
    { "parser.d.ts": undefined },
    `The packed ${name} holds no type file (*.d.ts).`,
  ],
  [
    "whose types do not resolve",
    { "parser.d.ts": 'export { parse } from "./missing.js";\n' },
    `The types of the packed ${name} failed the check above`,
  ],
  [
    "with no muxa command",
    { muxa: undefined },
    `The installed ${name} has no \`muxa\` command: \`bin\` names a file the package lacks.`,
  ],
  [
    "that prints another version",
    { muxa: "#!/bin/sh\necho 9.9.9\n" },
    `The installed ${name} printed "9.9.9" for --version, not "${version}".`,
  ],
])("fails for a package %s, and prints no file to publish", (_, files, message) => {
  const { status, stdout, stderr } = check(files);
  expect(status).toBe(1);
  expect(stdout).toBe("");
  expect(stderr).toContain(message);
});

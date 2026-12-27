import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { writeProgram } from "../../checks/tests/programs.mjs";

const target = `${process.arch === "arm64" ? "aarch64" : "x86_64"}-${process.platform === "darwin" ? "apple-darwin" : "unknown-linux-gnu"}`;
const table = (name, repo, version, file) =>
  `[${name}]\nrepo = "${repo}"\nversion = "${version}"\nfile = "${file}"\n`;
const ZIZMOR = table("zizmor", "zizmorcore/zizmor", "v1.33.1", "zizmor-{target}.tar.gz");
const DNSCONTROL = table(
  "dnscontrol",
  "DNSControl/dnscontrol",
  "v5.13.0",
  "dnscontrol_{version}_{os_arch}.tar.gz",
);
const osArch =
  process.platform === "darwin"
    ? "darwin_all"
    : `linux_${process.arch === "arm64" ? "arm64" : "amd64"}`;

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "install-tools-"));
  for (const dir of ["maintenance/tools", "releases", "bin"])
    mkdirSync(join(root, dir), { recursive: true });
  copyFileSync(
    join(import.meta.dirname, "install-tools.sh"),
    join(root, "maintenance/tools/install-tools.sh"),
  );
  // Stands in for GitHub: it copies the release file named in the URL out of `releases/`, logs the URL, and fails as curl does with no network when there is no such file.
  writeProgram(
    join(root, "bin/curl"),
    `#!/bin/bash
while [ $# -gt 1 ]; do [ "$1" = --output ] && out="$2"; shift; done
echo "$1" >> "${root}/urls.txt"
cp "${root}/releases/\${1##*/}" "$out" 2>/dev/null || { echo "curl: (6) Could not resolve host: github.com" >&2; exit 6; }
`,
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function release(file, name, output) {
  const cwd = join(root, "releases");
  writeProgram(join(cwd, name), `#!/bin/sh\necho ${output}\n`);
  const [command, flags] = file.endsWith(".zip") ? ["zip", "-q"] : ["tar", "-czf"];
  const { status, stderr } = spawnSync(command, [flags, file, name], { cwd, encoding: "utf8" });
  if (status !== 0) throw new Error(stderr);
}

function install(toolsToml, ...args) {
  writeFileSync(join(root, "tools.toml"), toolsToml);
  return spawnSync("bash", [join(root, "maintenance/tools/install-tools.sh"), ...args], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${join(root, "bin")}:${process.env.PATH}` },
  });
}

const runTool = (name) =>
  spawnSync(join(root, ".tools/bin", name), { encoding: "utf8" }).stdout.trim();
const urls = () => readFileSync(join(root, "urls.txt"), "utf8").trim().split("\n");

test("installs a tool from a .zip, and one from the .tar.gz for this machine", () => {
  release("swiftformat.zip", "swiftformat", "formatted");
  release(`zizmor-${target}.tar.gz`, "zizmor", "audited");
  const { status, stderr } = install(
    `${table("swiftformat", "nicklockwood/SwiftFormat", "0.64.7", "swiftformat.zip")}\n${ZIZMOR}`,
  );
  expect(stderr).toBe("");
  expect(status).toBe(0);
  expect(runTool("swiftformat")).toBe("formatted");
  expect(runTool("zizmor")).toBe("audited");
  expect(urls()).toEqual([
    "https://github.com/nicklockwood/SwiftFormat/releases/download/0.64.7/swiftformat.zip",
    `https://github.com/zizmorcore/zizmor/releases/download/v1.33.1/zizmor-${target}.tar.gz`,
  ]);
});

test("fills the names of a GoReleaser file: the version without its v, and this machine", () => {
  release(`dnscontrol_5.13.0_${osArch}.tar.gz`, "dnscontrol", "compared");
  expect(install(DNSCONTROL).stderr).toBe("");
  expect(runTool("dnscontrol")).toBe("compared");
  expect(urls()).toEqual([
    `https://github.com/DNSControl/dnscontrol/releases/download/v5.13.0/dnscontrol_5.13.0_${osArch}.tar.gz`,
  ]);
});

// `lint:workflows` compares the tool's own copy of tools.toml, so a copy for a tool that was left out would stop its install.
test("installs only the tool it is given, and leaves every other one to its own install", () => {
  release(`zizmor-${target}.tar.gz`, "zizmor", "audited");
  release(`dnscontrol_5.13.0_${osArch}.tar.gz`, "dnscontrol", "compared");
  const both = `${ZIZMOR}\n${DNSCONTROL}`;
  expect(install(both, "dnscontrol").status).toBe(0);
  expect(urls()).toHaveLength(1);
  expect(runTool("dnscontrol")).toBe("compared");
  expect(readFileSync(join(root, ".tools/dnscontrol/tools.toml"), "utf8")).toBe(both);
  expect(existsSync(join(root, ".tools/zizmor/tools.toml"))).toBe(false);
  expect(install(both, "zizmor").status).toBe(0);
  expect(runTool("zizmor")).toBe("audited");
  expect(urls()).toHaveLength(2);
});

test("fails on a name that tools.toml does not have", () => {
  const { status, stderr } = install(ZIZMOR, "zizmo");
  expect(status).toBe(1);
  expect(stderr).toContain("tools.toml has no tool named zizmo");
});

test("downloads nothing on a second run, and the new version after its pin moves", () => {
  release(`zizmor-${target}.tar.gz`, "zizmor", "old");
  install(ZIZMOR);
  install(ZIZMOR);
  expect(urls()).toHaveLength(1);
  release(`zizmor-${target}.tar.gz`, "zizmor", "new");
  install(ZIZMOR.replace("v1.33.1", "v1.34.0"));
  expect(urls()).toHaveLength(2);
  expect(runTool("zizmor")).toBe("new");
});

test("says what to do when the download fails, and installs on the next run", () => {
  const { status, stderr } = install(ZIZMOR);
  expect(status).toBe(1);
  expect(stderr).toContain("Check the network connection");
  // `lint:workflows` compares this copy with tools.toml, so without it the next run installs again.
  expect(existsSync(join(root, ".tools/zizmor/tools.toml"))).toBe(false);
  release(`zizmor-${target}.tar.gz`, "zizmor", "audited");
  expect(install(ZIZMOR).status).toBe(0);
  expect(runTool("zizmor")).toBe("audited");
});

test("names a file of a kind it cannot unpack", () => {
  writeFileSync(join(root, "releases/tool.dmg"), "");
  const { status, stderr } = install(table("tool", "owner/tool", "1.0.0", "tool.dmg"));
  expect(status).toBe(1);
  expect(stderr).toContain("only a .zip or a .tar.gz");
});

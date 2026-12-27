#!/usr/bin/env bun
// Print a dependency snapshot of every version pin, for GitHub's dependency submission API (https://docs.github.com/en/rest/dependency-graph/dependency-submission).
//
//   bun maintenance/updates/build-dependency-snapshot.mjs <report.json>
//
// <report.json> is the file Renovate writes with `reportType: file`, run on the whole repo; each bun.lock beside a package.json in it adds its transitive packages. Only an installed version is sent, never a range, because GitHub raises an alert for a range when any version in it has a hole. The workflow's GITHUB_* variables fill the commit, the ref, and the job. Why GitHub's own parsing is not enough is in maintenance/updates/README.md, "Security advisories".

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { installedKey, namesInKey, parseLock } from "./bun-lock.mjs";
import { fail, readPackageFiles } from "./renovate-report.mjs";

// GitHub writes a scoped npm name with `%40` in its own package URLs.
const npmUrl = (name, version) => `pkg:npm/${name.replace(/^@/, "%40")}@${version}`;

// The package.json fields whose packages the app itself can load; Renovate names each pin's field in its depType.
const runtimeFields = ["dependencies", "optionalDependencies", "peerDependencies"];

// A pin GitHub keeps no advisories for gets no package URL; its reason is in maintenance/updates/README.md, "Version pins with no advisory source". A pin with no version of its own (`node-version-file`) is sent where its version is, and a workspace package is the repo's own code.
const leftOut = (dep) =>
  (!dep.currentValue && dep.skipReason === "unspecified-version") ||
  dep.currentValue?.startsWith("workspace:") ||
  dep.depType === "github-runner" ||
  dep.datasource === "github-runners" ||
  dep.datasource === "docker" ||
  dep.datasource === "node-version" ||
  (dep.datasource === "github-releases" && dep.packageName === "actions/node-versions");

// The package URL of a tool downloaded from a GitHub release, by its repo. Both are Rust crates, and GitHub keeps its Rust advisories by crate name.
const toolUrls = {
  "lycheeverse/lychee": (version) => `pkg:cargo/lychee@${version}`,
  "zizmorcore/zizmor": (version) => `pkg:cargo/zizmor@${version.replace(/^v/, "")}`,
};

const isExact = (version) => /^\d+\.\d+\.\d+[^\s|]*$/.test(version);

/** @returns {{ url: string | undefined, scope: "runtime" | "development" } | undefined} no `url` for an npm range, whose version is in bun.lock */
const packageOf = (dep) => {
  const name = dep.packageName ?? dep.depName;
  if (dep.datasource === "npm")
    return {
      url: isExact(dep.currentValue) ? npmUrl(name, dep.currentValue) : undefined,
      scope: runtimeFields.includes(dep.depType) ? "runtime" : "development",
    };
  if (dep.datasource === "github-tags" && dep.depType === "action")
    return {
      url: `pkg:githubactions/${name}@${dep.currentValue.replace(/^v/, "")}`,
      scope: "development",
    };
  if (dep.datasource === "github-releases" && toolUrls[dep.depName])
    return { url: toolUrls[dep.depName](dep.currentValue), scope: "development" };
};

/** @returns {Set<string>} the bun.lock keys that a path from a workspace's runtime fields reaches */
const runtimeKeys = ({ workspaces = {}, packages }) => {
  const workspaceNamed = Object.fromEntries(Object.values(workspaces).map((ws) => [ws.name, ws]));
  const reached = new Set();
  const visit = (path, { optionalPeers = [], ...fields }) => {
    for (const name of runtimeFields.flatMap((field) => Object.keys(fields[field] ?? {}))) {
      if (optionalPeers.includes(name)) continue;
      const key = installedKey(packages, path, name);
      if (!key || reached.has(key)) continue;
      reached.add(key);
      const [id, , info] = packages[key];
      if (id.includes("@workspace:")) visit([name], workspaceNamed[name]);
      else visit(namesInKey(key), info);
    }
  };
  for (const [folder, workspace] of Object.entries(workspaces))
    visit(folder === "" ? [] : [workspace.name], workspace);
  return reached;
};

/** @returns {string | undefined} the package URL of an entry of bun.lock (`zod@4.1.0`), undefined for a workspace of the repo */
const packageUrl = (id) => {
  const at = id.lastIndexOf("@");
  const version = id.slice(at + 1);
  if (version.startsWith("workspace:")) return;
  if (!/^\d/.test(version))
    throw new Error(
      `bun.lock holds ${id}, which is not a registry version; build-dependency-snapshot.mjs has no package URL for it.`,
    );
  return npmUrl(id.slice(0, at), version);
};

/** @returns {[string, "runtime" | "development"][]} the package URL and the scope of every registry package in the lockfile */
const lockedPackages = (lockText) => {
  const lock = parseLock(lockText);
  const runtime = runtimeKeys(lock);
  return Object.entries(lock.packages).flatMap(([key, [id]]) => {
    const url = packageUrl(id);
    return url ? [[url, runtime.has(key) ? "runtime" : "development"]] : [];
  });
};

/** @returns {string | undefined} the package URL of the version that the nearest bun.lock at or above `packageFile` installs for it; none for a package in no lockfile */
const installedUrl = ({ packageFile, dep }, readLock) => {
  for (let folder = dirname(packageFile); ; folder = dirname(folder)) {
    const text = readLock(join(folder, "bun.lock"));
    if (text) {
      const { workspaces = {}, packages } = parseLock(text);
      const workspace = relative(folder, dirname(packageFile));
      const path = workspace ? [workspaces[workspace]?.name].filter(Boolean) : [];
      const key = installedKey(packages, path, dep.depName);
      return key && packageUrl(packages[key][0]);
    }
    if (folder === ".") return;
  }
};

/** @param readLock reads a bun.lock by its path from the repo root, undefined when there is none */
export const buildManifests = (packageFiles, readLock) => {
  const manifests = {};
  const unknown = [];
  for (const [manager, files] of Object.entries(packageFiles))
    for (const { packageFile, deps } of files) {
      const resolved = manifests[packageFile]?.resolved ?? {};
      for (const dep of deps) {
        if (leftOut(dep)) continue;
        const pkg = dep.currentValue ? packageOf(dep) : undefined;
        if (pkg && dep.datasource === "npm") {
          pkg.url ??= installedUrl({ packageFile, dep }, readLock);
          // Nothing installs this one, such as an optional peer.
          if (!pkg.url) continue;
        }
        if (!pkg) {
          unknown.push(
            `${dep.depName} (${dep.datasource}, ${dep.currentValue ?? "no version"}) in ${packageFile}`,
          );
          continue;
        }
        resolved[pkg.url] = { package_url: pkg.url, relationship: "direct", scope: pkg.scope };
      }
      const lockText =
        manager === "bun" ? readLock(join(dirname(packageFile), "bun.lock")) : undefined;
      for (const [url, scope] of lockText ? lockedPackages(lockText) : []) {
        resolved[url] ??= { package_url: url, relationship: "indirect", scope };
        // One version can stand in bun.lock at two places, and one of them is enough for the app to load it.
        if (scope === "runtime") resolved[url].scope = scope;
      }
      if (Object.keys(resolved).length)
        manifests[packageFile] = {
          name: packageFile,
          file: { source_location: packageFile },
          resolved,
        };
    }
  return { manifests, unknown };
};

if (import.meta.main) {
  const env = process.env;
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  // The report names each file from the repo root, which is above this folder when the project sits in a subfolder of its repo.
  const root = git("rev-parse", "--show-toplevel");
  const script = `${git("rev-parse", "--show-prefix")}maintenance/updates/build-dependency-snapshot.mjs`;
  let built;
  try {
    built = buildManifests(readPackageFiles(process.argv[2]), (path) => {
      const full = join(root, path);
      return existsSync(full) ? readFileSync(full, "utf8") : undefined;
    });
  } catch (err) {
    fail(err.message);
  }
  if (built.unknown.length)
    fail(
      `build-dependency-snapshot.mjs has no package URL for these pins, so GitHub would raise no alert for them; add a rule or a reason to leave them out:\n${built.unknown.join("\n")}`,
    );
  const snapshot = {
    version: 0,
    sha: env.GITHUB_SHA,
    ref: env.GITHUB_REF,
    // GitHub replaces the last snapshot with the same correlator, so a pin removed from the repo drops out of the graph.
    job: { correlator: `${env.GITHUB_WORKFLOW} ${env.GITHUB_JOB}`, id: env.GITHUB_RUN_ID },
    detector: {
      name: script,
      version: "1",
      url: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/blob/${env.GITHUB_SHA}/${script}`,
    },
    scanned: new Date().toISOString(),
    manifests: built.manifests,
  };
  console.log(JSON.stringify(snapshot, null, 2));
}

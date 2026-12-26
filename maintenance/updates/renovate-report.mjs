// Read Renovate's report, the file it writes with `reportType: file` (https://docs.renovatebot.com/self-hosted-configuration/#reporttype), and name the places in the pin list, for the scripts in this folder.

import { readFileSync } from "node:fs";

export const PINS_LIST = "maintenance/updates/renovate-pins.json";

export const pinPlace = ({ file, depName }) => `${depName} in ${file}`;

export const fail = (message) => {
  console.error(message);
  process.exit(1);
};

/** What `pins` holds beyond `others`, counted, so two pins with one name in one file are two pins. */
export const pinsBeyond = (pins, others) => {
  const left = Map.groupBy(others, pinPlace);
  return pins.filter((pin) => !left.get(pinPlace(pin))?.pop());
};

const readRepository = (reportPath, field) => {
  let report;
  try {
    report = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch (err) {
    fail(`Cannot read the Renovate report at ${reportPath}: ${err.message}`);
  }
  // `reportType` is experimental, so its shape can change in any Renovate release.
  const value = Object.values(report?.repositories ?? {})[0]?.[field];
  if (!value) fail(`The Renovate report at ${reportPath} has no ${field}; its shape changed.`);
  return value;
};

/** @returns {{ branchName: string, prNo?: number, prTitle: string, result: string }[]} each branch of the run, with what became of it: `error` when Renovate could not update it, `pr-edited` when it left a PR with commits by hand alone */
export const readBranches = (reportPath) => readRepository(reportPath, "branches");

/** @returns {Record<string, { packageFile: string, deps: { depName: string, packageName?: string, datasource?: string, depType?: string, currentValue?: string, skipReason?: string }[] }[]>} the package files Renovate found, by manager, each named from the repo root */
export const readPackageFiles = (reportPath) => {
  return Object.fromEntries(
    Object.entries(readRepository(reportPath, "packageFiles")).map(([manager, list]) => [
      manager,
      list.map((f) => ({ ...f, deps: f.deps ?? [] })),
    ]),
  );
};

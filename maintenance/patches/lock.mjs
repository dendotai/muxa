// Reads bun.lock for the update scripts.

const dependencyFields = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

// The keys a workspace of bun.lock lists in its package.json.
export const listedPackages = (workspace) =>
  dependencyFields.flatMap((field) => Object.keys(workspace[field] ?? {}));

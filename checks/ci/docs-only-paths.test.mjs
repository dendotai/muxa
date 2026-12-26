import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";

const WORKFLOWS = join(import.meta.dirname, "../../.github/workflows");

// GitHub cannot share a path list between workflow files, so each workflow that skips a change to docs alone holds its own copy of this one.
const DOCS_ONLY = ["**.md", "docs/**", "LICENSE", ".gitignore", ".editorconfig"];

// A project's workflow that does read one of these files names it here with the reason, as `"test.yml": { "CLAUDE.md": "a test reads its module table" }`. The workflow then leaves the path out of its list, or names it in `paths` after the `!` entries.
const READ_ANYWAY = {};

const workflows = readdirSync(WORKFLOWS).map((file) => [
  file,
  parse(readFileSync(join(WORKFLOWS, file), "utf8")),
]);

const lists = workflows.flatMap(([file, { on }]) =>
  Object.entries(on).flatMap(([event, filter]) => {
    const { paths = [], "paths-ignore": ignored } = filter ?? {};
    if (ignored) return [{ file, event, skipped: ignored, readAnyway: [] }];
    // A list with no `!` names what the workflow reads, and skips docs by not naming them.
    const lastSkip = paths.findLastIndex((path) => path.startsWith("!"));
    if (lastSkip < 0) return [];
    return [
      {
        file,
        event,
        skipped: paths.filter((path) => path.startsWith("!")).map((path) => path.slice(1)),
        readAnyway: paths.slice(lastSkip + 1),
      },
    ];
  }),
);

test("each workflow that skips docs skips the same paths", () => {
  const expected = lists.map(({ file, event }) => {
    const readAnyway = Object.keys(READ_ANYWAY[file] ?? {});
    return {
      file,
      event,
      skipped: DOCS_ONLY.filter((path) => !readAnyway.includes(path)),
      readAnyway: readAnyway.filter((path) => !DOCS_ONLY.includes(path)),
    };
  });
  expect(lists).toEqual(expected);
});

test("a step that looks for a commit with no run skips the same paths", () => {
  // The jq filter of `report-stalled-after-merge-runs` in maintenance.yml.
  const filters = workflows
    .flatMap(([, { jobs }]) => Object.values(jobs))
    .flatMap(({ steps }) => steps ?? [])
    .filter(({ run }) => run?.includes(".files[].filename"))
    .map(({ run }) => run.match(/\.files\[\]\.filename \| select\(\((.*?)\) \| not\)/)?.[1]);
  const paths = filters.map((filter) =>
    filter?.split(" or ").map((test) =>
      test
        .replace(/^endswith\("(.*)"\)$/, "**$1")
        .replace(/^startswith\("(.*)"\)$/, "$1**")
        .replace(/^\. == "(.*)"$/, "$1"),
    ),
  );
  expect(paths).toEqual(filters.map(() => DOCS_ONLY));
});

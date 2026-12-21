import { afterEach, describe, expect, test } from "vitest";
import { pinsToAdd, prBody, prCreateArgs } from "./open-pins-pr.mjs";

const widget = { file: "deps/Package.resolved", depName: "acme/widget" };
const gadget = { file: "deps/project.pbxproj", depName: "acme/gadget" };

describe("pinsToAdd", () => {
  test("adds every pin the list lacks", () => {
    expect(pinsToAdd([widget, gadget], [])).toEqual([widget, gadget]);
  });

  test("skips a pin the open PR's list already holds", () => {
    expect(pinsToAdd([widget, gadget], [widget])).toEqual([gadget]);
  });

  test("adds nothing when the list holds every pin", () => {
    expect(pinsToAdd([widget], [gadget, widget])).toEqual([]);
  });

  test("adds a pin the report names twice only once", () => {
    expect(pinsToAdd([widget, widget], [])).toEqual([widget]);
  });
});

describe("prBody", () => {
  test("lists each pin the PR adds", () => {
    expect(prBody([widget, gadget])).toContain(
      "- `acme/widget` in `deps/Package.resolved`\n- `acme/gadget` in `deps/project.pbxproj`",
    );
  });
});

describe("prCreateArgs", () => {
  const pr = {
    repo: "acme/acme-com",
    base: "dev",
    branch: "renovate-pins/add-missing-1-1",
    title: "t",
    body: "b",
  };
  afterEach(() => {
    delete process.env.WORKFLOW_DEFAULT_ASSIGNEE;
  });

  test("assigns the PR to the login in WORKFLOW_DEFAULT_ASSIGNEE", () => {
    process.env.WORKFLOW_DEFAULT_ASSIGNEE = "ada";
    expect(prCreateArgs(pr)).toEqual([
      "pr",
      "create",
      "--repo",
      "acme/acme-com",
      "--base",
      "dev",
      "--head",
      "renovate-pins/add-missing-1-1",
      "--title",
      "t",
      "--body",
      "b",
      "--assignee",
      "ada",
    ]);
  });

  test("opens the PR with no assignee when the variable is empty", () => {
    process.env.WORKFLOW_DEFAULT_ASSIGNEE = "";
    expect(prCreateArgs(pr)).not.toContain("--assignee");
  });
});

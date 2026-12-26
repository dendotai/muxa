#!/usr/bin/env bun
// Opens the issue "Fix: <workflow> on dev is red" for each workflow that runs on `dev` with no PR behind it and has a job that has been red for over a day; closes it when no job is red any more (README.md, "A red workflow on `dev`").
//
//   REPO=<owner>/<name> bun checks/ci/report-red-workflows.mjs

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { parse } from "yaml";

const DAY_MS = 86_400_000;
const { REPO, WORKFLOW_DEFAULT_ASSIGNEE: assignee } = process.env;
// 100 runs are over 1 MB of JSON, the most that Node takes by default.
const run = (command, ...args) =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: Number.POSITIVE_INFINITY });
const root = run("git", "rev-parse", "--show-toplevel").trim();
const WORKFLOWS = ".github/workflows";

// The last pattern that matches decides, and a filter with only tags runs for no branch.
function pushReachesDev(filter) {
  const { branches, "branches-ignore": ignored } = filter ?? {};
  if (branches) {
    const last = branches.findLast((pattern) => matchesGlob("dev", pattern.replace(/^!/, "")));
    return last !== undefined && !last.startsWith("!");
  }
  if (ignored) return !ignored.some((pattern) => matchesGlob("dev", pattern));
  return !(filter?.tags || filter?.["tags-ignore"]);
}

function eventsOnDev(on) {
  const names = typeof on === "string" ? [on] : Array.isArray(on) ? on : Object.keys(on);
  return names.filter(
    (name) => name === "schedule" || (name === "push" && pushReachesDev(on[name])),
  );
}

const isRed = ({ conclusion }) => ["failure", "timed_out", "startup_failure"].includes(conclusion);
const isGreen = ({ conclusion }) => conclusion === "success";
const byHand = ({ event }) => event === "workflow_dispatch";

function runsOf(file, event) {
  const query = `branch=dev&event=${event}&status=completed&per_page=100`;
  try {
    const answer = run("gh", "api", `repos/${REPO}/actions/workflows/${file}/runs?${query}`);
    return JSON.parse(answer).workflow_runs;
  } catch (error) {
    // GitHub does not know a workflow file that has never run.
    if (`${error.stderr}`.includes("HTTP 404")) return [];
    throw error;
  }
}

// GitHub makes no job for a run it could not start, so the start counts as a job of its own.
const START = "the start of the run";
const jobsByRun = new Map();
function jobsOf({ id, conclusion }) {
  if (!jobsByRun.has(id)) {
    const start = { name: START, conclusion: "success" };
    jobsByRun.set(
      id,
      conclusion === "startup_failure"
        ? [{ ...start, conclusion }]
        : // The answer holds each job's latest attempt, so a re-run that passed is green.
          [
            start,
            ...JSON.parse(run("gh", "api", `repos/${REPO}/actions/runs/${id}/jobs?per_page=100`))
              .jobs,
          ],
    );
  }
  return jobsByRun.get(id);
}

// Each red job with the first run of its unbroken row of red runs. One job is judged alone, because a green run may have skipped the job that is red.
function redJobs(runs) {
  const firstRed = new Map();
  if (!runs.some((r) => isRed(r) && !byHand(r))) return firstRed;
  // A job that the workflow no longer has can never turn green. A skipped job is in the list too.
  const newest = runs.find(({ conclusion }) => conclusion !== "startup_failure");
  const names = new Set([START, ...(newest ? jobsOf(newest) : []).map(({ name }) => name)]);
  runs.forEach((r, i) => {
    if (!isRed(r) || byHand(r)) return;
    for (const { name } of jobsOf(r).filter((job) => isRed(job) && names.has(job.name))) {
      // The run right after a red one is the likeliest to pass, and each run read is a call.
      const passedLater = runs
        .slice(0, i)
        .reverse()
        .some((later) => jobsOf(later).some((job) => job.name === name && isGreen(job)));
      if (!passedLater) firstRed.set(name, r);
    }
  });
  return firstRed;
}

const openIssues = JSON.parse(
  run(
    ..."gh issue list --state open --label bug --limit 500 --json number,title --repo".split(" "),
    REPO,
  ),
);

for (const file of readdirSync(join(root, WORKFLOWS)).filter((name) => /\.ya?ml$/.test(name))) {
  const workflow = parse(readFileSync(join(root, WORKFLOWS, file), "utf8"));
  const events = eventsOnDev(workflow.on);
  if (!events.length) continue;
  const runs = [...events, "workflow_dispatch"]
    .flatMap((event) => runsOf(file, event))
    .filter((r) => isRed(r) || isGreen(r))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const red = [...redJobs(runs)];
  const name = workflow.name ?? file;
  const title = `Fix: ${name} on dev is red`;
  const issue = openIssues.find((open) => open.title === title);
  if (!red.length) {
    if (issue && runs.some(isGreen)) {
      const comment = `Every job of \`${name}\` on \`dev\` passes again.`;
      run("gh", "issue", "close", `${issue.number}`, "--repo", REPO, "--comment", comment);
      console.log(`Closed #${issue.number}: ${title}`);
    }
  } else if (
    !issue &&
    red.some(([, first]) => Date.parse(first.created_at) < Date.now() - DAY_MS)
  ) {
    const lines = red.map(([job, first]) => `- \`${job}\`, first in ${first.html_url}`);
    const body = `\`${name}\` on \`dev\` has been red for over a day. The red jobs:\n\n${lines.join("\n")}\n\nThis issue closes when each of them passes again, in a run started by hand too.`;
    const create = ["issue", "create", "--repo", REPO, "--title", title, "--body", body];
    run("gh", ...create, "--label", "bug", ...(assignee ? ["--assignee", assignee] : []));
    console.log(`Opened: ${title}`);
  }
}

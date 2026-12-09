import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sampleProject, startLines } from "../simulated-screen/sample-project";
import { sampleFiles } from "./files";

function fileText(path: string): string {
  const file = sampleFiles.find((candidate) => candidate.path === path);
  if (!file) throw new Error(`The sample project has no ${path}`);
  return file.text;
}

function devScript(packageJsonPath: string): string | undefined {
  const { scripts } = JSON.parse(fileText(packageJsonPath)) as { scripts?: { dev?: string } };
  return scripts?.dev;
}

// The component exports no data, so the words of the page's command are read from its source.
const explainedCommand = readFileSync(
  new URL("../components/explained-command.tsx", import.meta.url),
  "utf8",
);
const pageCommand = [...explainedCommand.matchAll(/\btext: (?:"([^"]*)"|'([^']*)'),\s*kind:/g)]
  .map((match) => match[1] ?? match[2] ?? "")
  .join(" ");

/** The text the simulated screen prints as the command of a script. */
function printedCommand(tabName: "api:dev" | "web:dev"): string | undefined {
  const [, , command] = startLines(tabName, true);
  return command?.map(({ text }) => text).join("");
}

describe("the files of the sample project", () => {
  it("are the files the simulated screen names, in its order", () => {
    expect(sampleFiles.map(({ path }) => path)).toEqual(sampleProject.filePaths);
    expect(fileText("package.json")).toBe(sampleProject.rootPackageJson);
  });

  it("run the page's muxa command as the root dev script", () => {
    expect(pageCommand).toMatch(/^muxa -s /);
    expect(devScript("package.json")).toBe(pageCommand.replaceAll('"', "'"));
  });

  it("have a dev script in each package the muxa command names", () => {
    const packages = [...(devScript("package.json") ?? "").matchAll(/-s (\S+) dev/g)].map(
      (match) => match[1] ?? "",
    );
    expect(packages).toEqual(["api", "web"]);
    const { workspaces } = JSON.parse(fileText("package.json")) as { workspaces: string[] };
    for (const name of packages) {
      expect(workspaces).toContain(name);
      expect(JSON.parse(fileText(`${name}/package.json`))).toMatchObject({ name });
      expect(devScript(`${name}/package.json`)).toBeTruthy();
    }
  });

  it("have the dev scripts the simulated screen prints", () => {
    expect(printedCommand("api:dev")).toBe(`> ${devScript("api/package.json")}`);
    expect(printedCommand("web:dev")).toBe(`> ${devScript("web/package.json")}`);
  });

  it("name the database the simulated screen connects to", () => {
    expect(fileText("compose.yaml")).toContain("POSTGRES_DB: shop");
    expect(fileText("api/src/server.ts")).toContain("localhost:5432/shop");
  });
});

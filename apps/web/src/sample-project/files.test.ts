import { describe, expect, it } from "vitest";
import { firstCommandLine } from "../command-line";
import {
  cartLineErrorPlaces,
  cartLineStatement,
  firstProcesses,
  sampleProject,
  startLines,
} from "../simulated-screen/sample-project";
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

const pageCommand = firstCommandLine;

/** The text the simulated screen prints as the command of a script. */
function printedCommand(tabName: "api:dev" | "web:dev"): string | undefined {
  const process = firstProcesses.find((candidate) => candidate.tabName === tabName);
  if (!process) throw new Error(`The sample project has no process ${tabName}`);
  const [, , command] = startLines(process, true);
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

  it("have a shop that reads at a glance: short files and no line that wraps", () => {
    const shop = sampleFiles.filter(({ path }) => path.startsWith("web/src/"));
    expect(shop.map(({ path }) => path)).toContain("web/src/App.tsx");
    for (const { path, text } of shop) {
      const lines = text.split("\n");
      expect(lines.length, path).toBeLessThanOrEqual(50);
      // The editor pane shows 66 characters of a line at the window's first size
      for (const line of lines) expect(line.length, `${path}: ${line}`).toBeLessThanOrEqual(66);
    }
  });

  it("have the statement the database refuses where the api's stack trace names it", () => {
    const lines = fileText("api/src/server.ts").split("\n");
    const [rows, answer, server] = cartLineErrorPlaces.map(({ line, column }) =>
      lines[line - 1]?.slice(column - 1),
    );
    expect(rows).toBe("await db.query(sql, values)).rows;");
    expect(answer).toBe("await rows(");
    expect(lines[cartLineErrorPlaces[1].line]).toContain(`"${cartLineStatement}"`);
    expect(server).toBe("await answer(");
  });

  it("name the database the simulated screen connects to", () => {
    expect(fileText("compose.yaml")).toContain("POSTGRES_DB: shop");
    expect(fileText("api/src/server.ts")).toContain("localhost:5432/shop");
  });
});

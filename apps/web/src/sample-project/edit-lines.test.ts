import { describe, expect, it } from "vitest";
import { type ProgramLine, rowText } from "../simulated-screen";
import { editLines, serverPath } from "./edit-lines";
import { sampleFiles } from "./files";
import { appPath } from "./run-app";

const all = { api: true, web: true, database: true };
const printed = (lines: ProgramLine[]) => lines.map(({ program, row }) => [program, rowText(row)]);

describe("the lines the programs print after an edit", () => {
  it("is Vite's hot reload for a text of web/src/App.tsx that compiles", () => {
    expect(printed(editLines(appPath, all, { compiled: true }))).toEqual([
      ["web", "[vite] (client) hmr update /src/App.tsx"],
    ]);
  });

  it("is Vite's error, with the place, for a text that does not compile", () => {
    const error = { message: 'Unexpected token, expected ","', line: 4, column: 44 };
    expect(printed(editLines(appPath, all, { compiled: false, error }))).toEqual([
      ["web", '[vite] Internal server error: src/App.tsx:4:44: Unexpected token, expected ","'],
    ]);
  });

  it("is nothing while the web server is stopped", () => {
    expect(editLines(appPath, { ...all, web: false }, { compiled: true })).toEqual([]);
  });

  it("is the restart of tsx watch and the api's start for api/src/server.ts", () => {
    expect(printed(editLines(serverPath, all))).toEqual([
      ["api", "[tsx] change in ./src/server.ts Restarting..."],
      ["api", "ready  api listening on http://localhost:3000"],
      ["api", "db     connected to postgres://localhost:5432/shop"],
    ]);
  });

  it("has the api's connection error while the database is stopped", () => {
    expect(printed(editLines(serverPath, { ...all, database: false })).at(-1)).toEqual([
      "api",
      "error  connect ECONNREFUSED 127.0.0.1:5432",
    ]);
  });

  it("is nothing while the api is stopped", () => {
    expect(editLines(serverPath, { ...all, api: false })).toEqual([]);
  });

  it("names the edited file of the shop in the hot reload", () => {
    const path = "web/src/components/ProductCard.tsx";
    expect(printed(editLines(path, all, { compiled: true }))).toEqual([
      ["web", "[vite] (client) hmr update /src/components/ProductCard.tsx"],
    ]);
  });

  it("names the file of the error, which may be another than the edited one", () => {
    const error = { message: "Unexpected token", file: "web/src/pages/CartPage.tsx", line: 9 };
    expect(printed(editLines(appPath, all, { compiled: false, error }))).toEqual([
      ["web", "[vite] Internal server error: src/pages/CartPage.tsx:9: Unexpected token"],
    ]);
  });

  it("is nothing for a file that no program watches", () => {
    const watched = (path: string) =>
      path.startsWith("web/src/") || path === serverPath || path === "package.json";
    const others = sampleFiles.map(({ path }) => path).filter((path) => !watched(path));
    expect(others).toEqual(["api/package.json", "web/package.json", "compose.yaml"]);
    for (const path of [...others, "package.json"]) expect(editLines(path, all)).toEqual([]);
  });
});

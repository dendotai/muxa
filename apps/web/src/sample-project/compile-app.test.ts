import { describe, expect, it } from "vitest";
import { buildTimeApp } from "./build-time-app.gen";
import { compileApp } from "./compile-app";
import { sampleFiles } from "./files";
import { createPreview, runtimeOf } from "./preview";
import { appPath, firstDrawError, loadApp } from "./run-app";
import { staticPage } from "./static-page";

/** The HTML a source text draws as the page, or the error that kept it from one. */
async function drawn(source: string) {
  const compiled = compileApp(source);
  if ("error" in compiled) return compiled;
  const preview = createPreview({
    running: () => ({ api: true, web: true, database: true }),
    print: () => {},
  });
  return staticPage(compiled.code, preview);
}

const greeting = `import { useState } from "react";

export function App() {
  const [name] = useState<string>("visitor");
  return <p>Hello, {name}</p>;
}`;

describe("the compiler of web/src/App.tsx", () => {
  it("turns a source text into a component that React draws", async () => {
    expect(await drawn(greeting)).toEqual({ html: "<p>Hello, visitor</p>" });
  });

  it("gives the build the script of the file as it was written", () => {
    const source = sampleFiles.find(({ path }) => path === appPath)?.text ?? "";
    expect(compileApp(source)).toEqual({ code: buildTimeApp.code });
  });

  it("names the line and the column of a text it cannot parse", async () => {
    expect(await drawn(greeting.replace('("visitor")', '("visitor"'))).toEqual({
      error: { message: 'Unexpected token, expected ","', line: 4, column: 44 },
    });
  });

  it("gives the browser's error, with no place, for a text that only the compiler can parse", () => {
    expect(compileApp("export const App = () => throw new Error();")).toEqual({
      error: { message: "Unexpected token 'throw'" },
    });
  });

  it("names the hooks of the script in the order of its text", () => {
    const compiled = compileApp(greeting.replace("return", "useEffect(() => {}, []);\n  return"));
    if ("error" in compiled) throw new Error(compiled.error.message);
    const preview = createPreview({
      running: () => ({ api: true, web: true, database: true }),
      print: () => {},
    });
    expect(loadApp(compiled.code, runtimeOf(preview))).toMatchObject({
      hooks: "useState useEffect",
    });
  });

  it("tells before a page load that a script throws as it draws a new page", () => {
    const firstDraw = (source: string) => {
      const compiled = compileApp(source);
      if ("error" in compiled) throw new Error(compiled.error.message);
      const preview = createPreview({
        running: () => ({ api: true, web: true, database: true }),
        print: () => {},
      });
      return firstDrawError(compiled.code, runtimeOf(preview));
    };
    expect(firstDraw(greeting)).toBeUndefined();
    expect(firstDraw(greeting.replace("{name}", "{nope.x}"))).toEqual({
      message: "nope is not defined",
      line: 5,
    });
    expect(firstDraw(greeting.replace('useState<string>("visitor")', "useState"))).toEqual({
      message: expect.stringContaining("iterable"),
      line: 4,
    });
    expect(firstDraw(greeting.replace("useState<string>", "useStat"))).toEqual({
      message: "useStat is not defined",
      line: 4,
    });
    expect(
      firstDraw(
        greeting
          .replace("{ useState }", "{ useState, useTransition }")
          .replace("return", "useTransition();\n  return"),
      ),
    ).toBeUndefined();
  });

  it("checks no types", async () => {
    expect(await drawn(greeting.replace('"visitor"', "42"))).toEqual({ html: "<p>Hello, 42</p>" });
  });

  it("gives an error for a text that exports no App", async () => {
    expect(await drawn("export const shop = 1;")).toEqual({
      error: { message: "web/src/App.tsx exports no App" },
    });
  });

  it("gives an error for an import of another package than react", async () => {
    expect(await drawn('import { z } from "zod";\nexport const App = () => z.string();')).toEqual({
      error: { message: "Cannot find module 'zod'", line: 1 },
    });
  });

  it("gives the error a script throws as it starts or as it draws, with its line", async () => {
    expect(await drawn(`shop.open();\n${greeting}`)).toEqual({
      error: { message: "shop is not defined", line: 1 },
    });
    expect(await drawn(greeting.replace("{name}", "{name.first.letter}"))).toMatchObject({
      error: { message: expect.stringContaining("letter") },
    });
  });
});

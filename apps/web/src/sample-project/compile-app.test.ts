import { describe, expect, it } from "vitest";
import { buildTimeApp } from "./build-time-app.gen";
import { compileApp } from "./compile-app";
import { sampleFiles } from "./files";
import { createPreview, runtimeOf } from "./preview";
import { appPath, firstDrawError, loadApp } from "./run-app";
import { staticPage } from "./static-page";

/** The scripts of a shop whose one file, `web/src/App.tsx`, has this text. */
const compile = (source: string) => compileApp((path) => (path === appPath ? source : undefined));

/** The scripts of the sample project's shop, with other texts for some files or with new files. */
function compileShop(changes: Record<string, string> = {}) {
  const texts = new Map([
    ...sampleFiles.map(({ path, text }): [string, string] => [path, text]),
    ...Object.entries(changes),
  ]);
  return compileApp((path) => texts.get(path));
}

/** The HTML a source text draws as the page, or the error that kept it from one. */
async function drawn(source: string) {
  const compiled = compile(source);
  if ("error" in compiled) return compiled;
  const preview = createPreview({
    running: () => ({ api: true, web: true, database: true }),
    print: () => {},
  });
  return staticPage(compiled.script, preview);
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

  it("gives the build the scripts of the files as they were written", () => {
    expect(compileShop()).toEqual({ script: buildTimeApp.script });
  });

  it("names the line and the column of a text it cannot parse", async () => {
    expect(await drawn(greeting.replace('("visitor")', '("visitor"'))).toEqual({
      error: { message: 'Unexpected token, expected ","', file: appPath, line: 4, column: 44 },
    });
  });

  it("gives the browser's error, with no place, for a text that only the compiler can parse", () => {
    expect(compile("export const App = () => throw new Error();")).toEqual({
      error: { message: "Unexpected token 'throw'", file: appPath },
    });
  });

  it("names the hooks of the script in the order of its text", () => {
    const compiled = compile(greeting.replace("return", "useEffect(() => {}, []);\n  return"));
    if ("error" in compiled) throw new Error(compiled.error.message);
    const preview = createPreview({
      running: () => ({ api: true, web: true, database: true }),
      print: () => {},
    });
    expect(loadApp(compiled.script, runtimeOf(preview))).toMatchObject({
      hooks: "useState useEffect",
    });
  });

  it("tells before a page load that a script throws as it draws a new page", () => {
    const firstDraw = (source: string) => {
      const compiled = compile(source);
      if ("error" in compiled) throw new Error(compiled.error.message);
      const preview = createPreview({
        running: () => ({ api: true, web: true, database: true }),
        print: () => {},
      });
      return firstDrawError(compiled.script, runtimeOf(preview));
    };
    expect(firstDraw(greeting)).toBeUndefined();
    expect(firstDraw(greeting.replace("{name}", "{nope.x}"))).toEqual({
      message: "nope is not defined",
      file: appPath,
      line: 5,
    });
    expect(firstDraw(greeting.replace('useState<string>("visitor")', "useState"))).toEqual({
      message: expect.stringContaining("iterable"),
      file: appPath,
      line: 4,
    });
    expect(firstDraw(greeting.replace("useState<string>", "useStat"))).toEqual({
      message: "useStat is not defined",
      file: appPath,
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
      error: { message: "web/src/App.tsx exports no App", file: appPath },
    });
  });

  it("gives an error for an import of another package than react", async () => {
    expect(await drawn('import { z } from "zod";\nexport const App = () => z.string();')).toEqual({
      error: { message: "Cannot find module 'zod'", file: appPath, line: 1, column: 19 },
    });
  });

  it("gives the error a script throws as it starts or as it draws, with its line", async () => {
    expect(await drawn(`shop.open();\n${greeting}`)).toEqual({
      error: { message: "shop is not defined", file: appPath, line: 1 },
    });
    expect(await drawn(greeting.replace("{name}", "{name.first.letter}"))).toMatchObject({
      error: { message: expect.stringContaining("letter") },
    });
  });
});

/** The HTML of the first page of a shop with these files, or the error that kept it from one. */
async function drawnShop(files: Record<string, string>) {
  const compiled = compileApp((path) => files[path]);
  if ("error" in compiled) return compiled;
  const preview = createPreview({
    running: () => ({ api: true, web: true, database: true }),
    print: () => {},
  });
  return staticPage(compiled.script, preview);
}

describe("the files of the shop", () => {
  const shopPaths = sampleFiles
    .map(({ path }) => path)
    .filter((path) => path.startsWith("web/src/"));

  it("are all reached from web/src/App.tsx, each compiled on its own", () => {
    const compiled = compileShop();
    if ("error" in compiled) throw new Error(compiled.error.message);
    const files = Object.keys(compiled.script.modules);
    expect(files[0]).toBe(appPath);
    expect([...files].sort()).toEqual([...shopPaths].sort());
  });

  it("import by name, by default, as a whole, with a file type, from a parent and by type", async () => {
    expect(
      await drawnShop({
        "web/src/App.tsx": `import Home from "./pages/Home.tsx";
import * as words from "./words";
import type { Word } from "./types";
const last: Word = words.last;
export const App = () => <Home last={last} />;`,
        "web/src/pages/Home.tsx": `import React, { Fragment } from "react";
import { first } from "../words.ts";
import { type Word } from "../types";
export default function Home({ last }: { last: Word }) {
  return <Fragment>{first} {React.Children.count(last)} {last}</Fragment>;
}`,
        "web/src/words.ts": `export const first = "one";\nexport const last = "two";`,
      }),
    ).toEqual({ html: "one 1 two" });
  });

  it("give an import of a missing file as an error of the importing file, with its place", () => {
    const source = sampleFiles.find(({ path }) => path === appPath)?.text ?? "";
    expect(
      compileShop({ [appPath]: source.replace("./components/Header", "./components/Nope") }),
    ).toEqual({
      error: {
        message: "Cannot find module './components/Nope'",
        file: appPath,
        line: 1,
        column: 24,
      },
    });
  });

  it("give the place of the file's name for an import of several lines", () => {
    expect(
      compile('import {\n  useState,\n} from "zod";\nexport const App = () => useState;'),
    ).toEqual({
      error: { message: "Cannot find module 'zod'", file: appPath, line: 3, column: 8 },
    });
  });

  it("reach no file outside web/src", () => {
    expect(
      compileShop({ [appPath]: 'import "../../api/src/server";\nexport const App = () => null;' }),
    ).toMatchObject({ error: { message: "Cannot find module '../../api/src/server'", line: 1 } });
  });

  it("name the file of a text that cannot be parsed", () => {
    const path = "web/src/pages/CartPage.tsx";
    const source = sampleFiles.find((file) => file.path === path)?.text ?? "";
    expect(compileShop({ [path]: source.replace("      ))}", "      )}") })).toEqual({
      error: {
        message: "Unexpected token",
        file: path,
        line: 13,
        column: 7,
      },
    });
  });

  it("name the file and the line of an error a component throws as it draws", async () => {
    const path = "web/src/components/Header.tsx";
    const source = sampleFiles.find((file) => file.path === path)?.text ?? "";
    const compiled = compileShop({
      [path]: source.replace(
        "  return (",
        '  if (count === 0) throw new Error("no header");\n  return (',
      ),
    });
    if ("error" in compiled) throw new Error(compiled.error.message);
    const preview = createPreview({
      running: () => ({ api: true, web: true, database: true }),
      print: () => {},
    });
    expect(await staticPage(compiled.script, preview)).toEqual({
      error: { message: "no header", file: path, line: 6 },
    });
  });

  it("run two files that import each other, each once", async () => {
    expect(
      await drawnShop({
        "web/src/App.tsx": `import { name } from "./name";
export const greeting = "Hello";
export const App = () => <p>{name()}</p>;`,
        "web/src/name.ts": `import { greeting } from "./App";
export const name = () => \`\${greeting}, visitor\`;`,
      }),
    ).toEqual({ html: "<p>Hello, visitor</p>" });
  });
});

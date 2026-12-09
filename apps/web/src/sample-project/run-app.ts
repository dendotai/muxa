import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import type { PreviewResponse } from "./preview";

/** The directory of the shop's source files, and the file whose `App` draws the page. */
export const appDir = "web/src";
export const appPath = `${appDir}/App.tsx`;

/** Why the shop's script did not become the page: a message, with the file and the place in it when they are known. */
export type AppError = { message: string; file?: string; line?: number; column?: number };

/** The shop as scripts: the compiled text of each source file that `web/src/App.tsx` reaches, by its path, the entry first. */
export type AppScript = { modules: Record<string, string> };

/** The packages a file of the shop imports by name. */
const packageNames = ["react", "react/jsx-runtime"];

/**
 * The file or package an import names, as Vite resolves it: a package by its name, and a file by
 * its path from the importing file, with or without `.ts` or `.tsx`. `undefined` when there is
 * none. `exists` tells whether a path is a file of the shop.
 */
export function resolveImport(
  from: string,
  specifier: string,
  exists: (path: string) => boolean,
): string | undefined {
  if (!specifier.startsWith(".")) return packageNames.includes(specifier) ? specifier : undefined;
  const names = from.split("/").slice(0, -1);
  for (const name of specifier.split("/")) {
    if (name === "..") names.pop();
    else if (name !== "." && name !== "") names.push(name);
  }
  const path = names.join("/");
  return [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`].find(exists);
}

// A file of the shop in a stack trace: each compiled file runs under its own path.
const placeInStack = /(?<![\w/.-])(web\/src\/[\w./-]+\.tsx?):(\d+):\d+/;

const scriptOf = (path: string, code: string) => `${code}\n//# sourceURL=${path}`;

/** The lines a browser counts before the first line of a script that `new Function` runs. */
const linesBeforeScript = (() => {
  try {
    new Function(scriptOf(appPath, "throw new Error()"))();
  } catch (error) {
    const [, , line] = (error instanceof Error && placeInStack.exec(error.stack ?? "")) || [];
    if (line !== undefined) return Number(line) - 1;
  }
  return 0;
})();

/**
 * An error the script threw as it ran, with the file and the line that the error's stack names
 * first, if it names any. The compiler keeps each line in its place and no column, so there is no
 * column.
 */
export function appErrorOf(error: unknown): AppError {
  if (!(error instanceof Error)) return { message: String(error) };
  const [, file, scriptLine] = placeInStack.exec(error.stack ?? "") ?? [];
  const line = Number(scriptLine) - linesBeforeScript;
  if (file === undefined) return { message: error.message };
  return line >= 1 ? { message: error.message, file, line } : { message: error.message, file };
}

/** The globals the shop's script reads, as a browser gives them to a page. */
export type AppRuntime = {
  fetch(path: string, init?: { method?: string; body?: unknown }): Promise<PreviewResponse>;
  location: { readonly pathname: string; assign(path: string): void; reload(): void };
  history: { back(): void };
};

/**
 * The component is called as a function, so every hook of the page belongs to its caller. `hooks`
 * names each hook the scripts call, in the order of their text: two scripts with the same `hooks`
 * can draw one page in turn and keep its state.
 */
export type LoadedApp = { App: () => React.ReactNode; hooks: string };

/**
 * Runs the compiled files of the shop, from `web/src/App.tsx` on, and returns the `App` it exports.
 * A file runs once, at its first import, as a CommonJS module does: a file that imports one that
 * is still running, in a cycle, gets what that one has exported so far. `react` is the page's own
 * unless another is given.
 */
export function loadApp(
  { modules }: AppScript,
  runtime: AppRuntime,
  react: typeof React = React,
): LoadedApp | { error: AppError } {
  const packages: Partial<Record<string, unknown>> = { react, "react/jsx-runtime": jsxRuntime };
  const loaded = new Map<string, Record<string, unknown>>();
  const load = (path: string): Record<string, unknown> => {
    const running = loaded.get(path);
    if (running) return running;
    const exports: Record<string, unknown> = {};
    loaded.set(path, exports);
    const require = (specifier: string) => {
      const found = resolveImport(path, specifier, (candidate) => candidate in modules);
      if (found === undefined) throw new Error(`Cannot find module '${specifier}'`);
      return packages[found] ?? load(found);
    };
    // The name of the file is in each stack trace of its script
    new Function(
      "require",
      "exports",
      "fetch",
      "window",
      "location",
      "history",
      scriptOf(path, modules[path] ?? ""),
    )(require, exports, runtime.fetch, runtime, runtime.location, runtime.history);
    return exports;
  };
  let App: unknown;
  try {
    ({ App } = load(appPath));
  } catch (error) {
    return { error: appErrorOf(error) };
  }
  if (typeof App !== "function") {
    return { error: { message: `${appPath} exports no App`, file: appPath } };
  }
  const hooks = Object.values(modules).flatMap((code) => code.match(/\buse[A-Z]\w*/g) ?? []);
  return { App: App as LoadedApp["App"], hooks: hooks.join(" ") };
}

class UnknownHook extends Error {}

const nothing = () => {};
const firstValue = (initial: unknown) => (typeof initial === "function" ? initial() : initial);

/** Each hook as its first call in a new page answers, with no page to keep a state or run an effect. */
const hooksOfNoPage: Partial<Record<string, unknown>> = {
  useState: (initial: unknown) => [firstValue(initial), nothing],
  useReducer: (_reducer: unknown, argument: unknown, initial?: (argument: unknown) => unknown) => [
    initial ? initial(argument) : argument,
    nothing,
  ],
  useRef: (current: unknown) => ({ current }),
  useMemo: (value: () => unknown) => value(),
  useCallback: (callback: unknown) => callback,
  useEffect: nothing,
  useLayoutEffect: nothing,
  useInsertionEffect: nothing,
  useDeferredValue: (value: unknown) => value,
  useId: () => "",
};

/**
 * The error a script throws as it draws a new page for the first time, before any answer, or
 * `undefined` when it draws. The script is called outside any page, so nothing of it shows, and
 * a script that calls a hook this check does not know counts as one that draws.
 */
export function firstDrawError(script: AppScript, runtime: AppRuntime): AppError | undefined {
  const react = new Proxy(React, {
    get(target, name, receiver) {
      if (typeof name !== "string" || !/^use[A-Z]/.test(name)) {
        return Reflect.get(target, name, receiver);
      }
      if (name in hooksOfNoPage) return hooksOfNoPage[name];
      // React's own `undefined` for a name it does not export, so the script throws its own error
      if (!(name in target)) return undefined;
      return () => {
        throw new UnknownHook(name);
      };
    },
  });
  const loaded = loadApp(script, runtime, react);
  if ("error" in loaded) return loaded.error;
  try {
    loaded.App();
  } catch (error) {
    if (error instanceof UnknownHook) return undefined;
    return appErrorOf(error);
  }
  return undefined;
}

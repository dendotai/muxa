import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import type { PreviewResponse } from "./preview";

export const appPath = "web/src/App.tsx";

/** Why the shop's script did not become the page: a message, with the place in `web/src/App.tsx` when it is known. */
export type AppError = { message: string; line?: number; column?: number };

const scriptLineOf = (error: Error) => {
  const [, line] = new RegExp(`${appPath}:(\\d+):\\d+`).exec(error.stack ?? "") ?? [];
  return line === undefined ? undefined : Number(line);
};

const scriptOf = (code: string) => `${code}\n//# sourceURL=${appPath}`;

/** The lines a browser counts before the first line of a script that `new Function` runs. */
const linesBeforeScript = (() => {
  try {
    new Function(scriptOf("throw new Error()"))();
  } catch (error) {
    if (error instanceof Error) return (scriptLineOf(error) ?? 1) - 1;
  }
  return 0;
})();

/**
 * An error the script threw as it ran, with the line of `web/src/App.tsx` when the error's stack
 * names one. The compiler keeps each line in its place and no column, so there is no column.
 */
export function appErrorOf(error: unknown): AppError {
  if (!(error instanceof Error)) return { message: String(error) };
  const scriptLine = scriptLineOf(error);
  const line = scriptLine === undefined ? undefined : scriptLine - linesBeforeScript;
  return line === undefined || line < 1
    ? { message: error.message }
    : { message: error.message, line };
}

/** The globals the shop's script reads, as a browser gives them to a page. */
export type AppRuntime = {
  fetch(path: string, init?: { method?: string; body?: unknown }): Promise<PreviewResponse>;
  location: { readonly pathname: string; assign(path: string): void; reload(): void };
  history: { back(): void };
};

/**
 * The component is called as a function, so every hook of the page belongs to its caller. `hooks`
 * names each hook the script calls, in the order of its text: two scripts with the same `hooks` can
 * draw one page in turn and keep its state.
 */
export type LoadedApp = { App: () => React.ReactNode; hooks: string };

/**
 * Runs the compiled `web/src/App.tsx` and returns the `App` it exports. The script imports `react`
 * alone, and `react` is the page's own unless another is given.
 */
export function loadApp(
  code: string,
  runtime: AppRuntime,
  react: typeof React = React,
): LoadedApp | { error: AppError } {
  const modules: Partial<Record<string, unknown>> = { react, "react/jsx-runtime": jsxRuntime };
  const require = (name: string) => {
    const found = modules[name];
    if (!found) throw new Error(`Cannot find module '${name}'`);
    return found;
  };
  const exports: { App?: unknown } = {};
  try {
    // The name of the file is in each stack trace of the script
    new Function("require", "exports", "fetch", "window", "location", "history", scriptOf(code))(
      require,
      exports,
      runtime.fetch,
      runtime,
      runtime.location,
      runtime.history,
    );
  } catch (error) {
    return { error: appErrorOf(error) };
  }
  const { App } = exports;
  if (typeof App !== "function") return { error: { message: `${appPath} exports no App` } };
  return { App: App as LoadedApp["App"], hooks: (code.match(/\buse[A-Z]\w*/g) ?? []).join(" ") };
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
export function firstDrawError(code: string, runtime: AppRuntime): AppError | undefined {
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
  const loaded = loadApp(code, runtime, react);
  if ("error" in loaded) return loaded.error;
  try {
    loaded.App();
  } catch (error) {
    if (error instanceof UnknownHook) return undefined;
    return appErrorOf(error);
  }
  return undefined;
}

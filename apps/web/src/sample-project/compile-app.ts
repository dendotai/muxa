import { transform } from "sucrase";
import { type AppError, type AppScript, appDir, appPath, resolveImport } from "./run-app";

type Compiled = { code: string } | { error: AppError };

/** One file as a script. The compiler checks no types, so the one error it knows is a text that it, or the browser after it, cannot parse. */
function compileFile(path: string, source: string): Compiled {
  let code: string;
  try {
    ({ code } = transform(source, {
      transforms: path.endsWith(".tsx")
        ? ["typescript", "jsx", "imports"]
        : ["typescript", "imports"],
      jsxRuntime: "automatic",
      production: true,
      filePath: path,
    }));
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const { loc } = error as Error & { loc?: { line: number; column: number } };
    // The compiler names the file before its message and the place after it
    const message = error.message
      .replace(`Error transforming ${path}: `, "")
      .replace(/ \(\d+:\d+\)$/, "");
    return { error: { message, file: path, line: loc?.line, column: loc?.column } };
  }
  // The compiler lets some texts through that are no script: the browser tells, and names no place
  try {
    new Function(code);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { error: { message: error.message, file: path } };
  }
  return { code };
}

/** The place of a text in a source, from an offset on, as its line and column, both from 1. */
function placeOf(source: string, text: string, from: number) {
  const at = source.indexOf(text, from);
  if (at < 0) return undefined;
  const before = source.slice(0, at).split("\n");
  return { line: before.length, column: (before.at(-1)?.length ?? 0) + 1 };
}

/** Each import the compiled file makes at run time, with the place of its name in the source. An import of types alone is gone by now. */
function importsOf(code: string, source: string) {
  const lineStarts = [0];
  for (const line of source.split("\n"))
    lineStarts.push((lineStarts.at(-1) ?? 0) + line.length + 1);
  return [...code.matchAll(/\brequire\((['"])([^'"\n]+)\1\)/g)].map(
    ({ 2: specifier = "", index }) => {
      // The compiler keeps each line in its place, and an import of several lines names its file on a later one
      const line = code.slice(0, index).split("\n").length;
      const from = lineStarts[line - 1] ?? 0;
      const place = placeOf(source, `"${specifier}"`, from) ??
        placeOf(source, `'${specifier}'`, from) ?? { line };
      return { specifier, column: undefined, ...place };
    },
  );
}

// The last text of each file with what the compiler made of it, so an edit compiles one file.
const compiledFiles = new Map<string, { source: string; compiled: Compiled }>();

/**
 * Compiles the shop to scripts for `loadApp`: `web/src/App.tsx` and each file it reaches through
 * its imports, each on its own. `text` gives the text of a file by its path, or `undefined` for a
 * path that is none; a file outside `web/src` is none to the shop. The first error ends it: a text that does not parse, or an
 * import of a file or a package that the shop does not have, each with its file and its place.
 */
export function compileApp(
  text: (path: string) => string | undefined,
): { script: AppScript } | { error: AppError } {
  const shopText = (path: string) => (path.startsWith(`${appDir}/`) ? text(path) : undefined);
  const modules: Record<string, string> = {};
  const waiting = [appPath];
  for (let path = waiting.shift(); path !== undefined; path = waiting.shift()) {
    if (path in modules) continue;
    const source = shopText(path) ?? "";
    let known = compiledFiles.get(path);
    if (known?.source !== source) {
      known = { source, compiled: compileFile(path, source) };
      compiledFiles.set(path, known);
    }
    if ("error" in known.compiled) return known.compiled;
    const { code } = known.compiled;
    modules[path] = code;
    for (const { specifier, line, column } of importsOf(code, source)) {
      const found = resolveImport(
        path,
        specifier,
        (candidate) => shopText(candidate) !== undefined,
      );
      if (found === undefined) {
        return {
          error: { message: `Cannot find module '${specifier}'`, file: path, line, column },
        };
      }
      if (shopText(found) !== undefined) waiting.push(found);
    }
  }
  return { script: { modules } };
}

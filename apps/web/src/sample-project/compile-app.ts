import { transform } from "sucrase";
import { type AppError, appPath } from "./run-app";

/**
 * Compiles the text of `web/src/App.tsx` to a script for `loadApp`. The compiler checks no types,
 * so the one error it knows is a text that it, or the browser after it, cannot parse.
 */
export function compileApp(source: string): { code: string } | { error: AppError } {
  let code: string;
  try {
    ({ code } = transform(source, {
      transforms: ["typescript", "jsx", "imports"],
      jsxRuntime: "automatic",
      production: true,
      filePath: appPath,
    }));
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const { loc } = error as Error & { loc?: { line: number; column: number } };
    // The compiler names the file before its message and the place after it
    const message = error.message
      .replace(`Error transforming ${appPath}: `, "")
      .replace(/ \(\d+:\d+\)$/, "");
    return { error: { message, line: loc?.line, column: loc?.column } };
  }
  // The compiler lets some texts through that are no script: the browser tells, and names no place
  try {
    new Function(code);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { error: { message: error.message } };
  }
  return { code };
}

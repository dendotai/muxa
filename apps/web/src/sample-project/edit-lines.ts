import {
  apiRestartLines,
  compileErrorLine,
  hotReloadLine,
  type Program,
  type ProgramLine,
} from "../simulated-screen";
import { type AppError, appDir } from "./run-app";

export const serverPath = "api/src/server.ts";

/** What the compiler made of the shop after an edit. Only the files in `web/src` are compiled. */
export type EditOutcome = { compiled: true } | { compiled: false; error: AppError };

const inPackage = (path: string, dir: string) => path.slice(dir.length + 1);

/**
 * The lines the programs print after an edit of a file of the sample project, as their real tools
 * do: Vite sends the changed file of the shop to the open page or reports the file it cannot
 * compile, which may be another than the edited one, and `tsx watch` starts the api again. No program watches any other file, and a stopped program
 * prints nothing.
 */
export function editLines(
  path: string,
  running: Record<Program, boolean>,
  outcome: EditOutcome = { compiled: true },
): ProgramLine[] {
  if (path.startsWith(`${appDir}/`) && running.web) {
    const row = outcome.compiled
      ? hotReloadLine(inPackage(path, "web"))
      : compileErrorLine(inPackage(outcome.error.file ?? path, "web"), outcome.error);
    return [{ program: "web", row }];
  }
  if (path === serverPath && running.api) {
    return apiRestartLines(inPackage(path, "api"), running.database).map((row) => ({
      program: "api",
      row,
    }));
  }
  return [];
}

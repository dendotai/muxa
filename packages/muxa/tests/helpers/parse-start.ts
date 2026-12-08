import { parseArguments, type StartCommand } from "@/parser";

/** The start that `argv` gives; throws when it gives another command kind */
export function parseStart(argv: string[]): StartCommand {
  const parsed = parseArguments(argv);
  if (parsed.kind !== "start") {
    throw new Error(`muxa ${argv.join(" ")} gives ${parsed.kind}, not a start`);
  }
  return parsed;
}

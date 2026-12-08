import { type CommandInPackage, packageCommands, type WorkspaceConfig } from "@/workspace";

/** What the Workspace gives one `-s` command, or the error it throws for it */
export function scriptCommand(
  workspace: WorkspaceConfig,
  target: string,
  script: string,
): CommandInPackage {
  const [planned] = packageCommands(workspace, [{ type: "script", target, script }]);
  if (!planned) throw new Error("packageCommands gave no command for one request");
  return planned;
}

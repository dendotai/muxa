/** What a file is to the editor: the kind its icon and its language follow. */
export type FileKind = "json" | "ts" | "tsx" | "compose" | "yaml";

// The names a desktop editor takes for a Compose file, before it looks at the file type
const composeNames = [/^compose(\..+)?\.ya?ml$/, /docker.*compose.*\.ya?ml$/];

const kindOfFileType: Partial<Record<string, FileKind>> = {
  json: "json",
  ts: "ts",
  tsx: "tsx",
  yaml: "yaml",
  yml: "yaml",
};

/** The kind of a file by its name, or `undefined` for a file type the editor does not know. */
export function fileKind(path: string): FileKind | undefined {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (composeNames.some((pattern) => pattern.test(name))) return "compose";
  return kindOfFileType[name.slice(name.lastIndexOf(".") + 1)];
}

/** The name of each kind's language, as a desktop editor's status bar has it. */
export const languageNames: Record<FileKind, string> = {
  json: "JSON",
  ts: "TypeScript",
  tsx: "TypeScript JSX",
  compose: "Compose",
  yaml: "YAML",
};

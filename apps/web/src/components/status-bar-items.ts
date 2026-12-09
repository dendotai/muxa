/** The Save item of the status bar: it saves the open file, and reacts only while that file has unsaved text. */
export function saveItem(openFile: { path: string; unsaved: boolean } | undefined): {
  name: string;
  enabled: boolean;
} {
  if (!openFile) return { name: "Save", enabled: false };
  const fileName = openFile.path.slice(openFile.path.lastIndexOf("/") + 1);
  return { name: `Save ${fileName}`, enabled: openFile.unsaved };
}

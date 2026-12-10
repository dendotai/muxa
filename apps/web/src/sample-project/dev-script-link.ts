import { commandLine } from "../command-line";
import { devScriptJson, readDevScript, writeDevScript } from "./dev-script";
import { type SampleProjectEdits, sampleProjectEdits } from "./edits";

const rootPackageJson = "package.json";

type CommandLineStore = Pick<typeof commandLine, "get" | "set" | "subscribe">;

/**
 * Links the command line and the `dev` script of the root `package.json`, which are one command.
 * A save of the file with a muxa command as its script sets the command line; with any other
 * script, as the one that runs concurrently, the command line keeps its text. An edit of the
 * command line writes the script into the file's text in the editor, unsaved edits and all, and
 * saves the file. Returns the function that ends the link.
 */
export function linkDevScript(
  line: CommandLineStore = commandLine,
  edits: SampleProjectEdits = sampleProjectEdits,
): () => void {
  // The side an edit came from keeps its text: the script of a command has other quotes than the
  // command, so an answer would change the text under the visitor's caret.
  let answering = false;
  const answer = (change: () => void) => {
    if (answering) return;
    answering = true;
    try {
      change();
    } finally {
      answering = false;
    }
  };

  const unsubscribeLine = line.subscribe(() =>
    answer(() => {
      const text = writeDevScript(edits.text(rootPackageJson) ?? "", line.get().text);
      if (text !== undefined) edits.writeFile(rootPackageJson, text);
    }),
  );
  const unsubscribeEdits = edits.subscribeSaves((path) => {
    if (path !== rootPackageJson) return;
    answer(() => {
      const script = readDevScript(edits.savedText(rootPackageJson) ?? "");
      if (script === undefined || !/^\s*muxa(\s|$)/.test(script)) return;
      // A script the command line already writes as it is: an edit elsewhere in the file.
      if (JSON.stringify(script) === devScriptJson(line.get().text)) return;
      line.set(script);
    });
  });
  return () => {
    unsubscribeLine();
    unsubscribeEdits();
  };
}

import { commandLine } from "../command-line";
import { devScriptJson, readDevScript, writeDevScript } from "./dev-script";
import { type SampleProjectEdits, sampleProjectEdits } from "./edits";

const rootPackageJson = "package.json";

type CommandLineStore = Pick<typeof commandLine, "get" | "set" | "subscribe">;

/**
 * Links the command line and the `dev` script of the root `package.json`, which are one command:
 * an edit of either sets the other. Returns the function that ends the link.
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
      if (text !== undefined) edits.setText(rootPackageJson, text);
    }),
  );
  const unsubscribeEdits = edits.subscribe((path) => {
    if (path !== rootPackageJson) return;
    answer(() => {
      const script = readDevScript(edits.text(rootPackageJson) ?? "");
      // A script the command line already writes as it is: an edit elsewhere in the file.
      if (script === undefined || JSON.stringify(script) === devScriptJson(line.get().text)) return;
      line.set(script);
    });
  });
  return () => {
    unsubscribeLine();
    unsubscribeEdits();
  };
}

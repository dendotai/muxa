import { buildTimeTokens, buildTimeTourTokens } from "./build-time-tokens.gen";
import { sampleFiles } from "./files";
import { plainTokens, type Token } from "./token";

export type { Token };

const originalTexts = new Map(sampleFiles.map(({ path, text }) => [path, text]));

let shikiTokens: ((path: string, text: string) => Token[][]) | undefined;
let loading: Promise<void> | undefined;

/**
 * Loads the highlighter, which is no part of the script the page starts with. A grammar compiles
 * a pattern at its first use, so each file of the sample project is coloured once here, with a pause
 * after each for the visitor's input, and an edit waits only for a pattern those files do not use.
 */
export function loadHighlighter(): Promise<void> {
  loading ??= import("./shiki-tokens")
    .then(async (shiki) => {
      for (const { path, text } of sampleFiles) {
        shiki.shikiTokens(path, text);
        await new Promise((resolve) => setTimeout(resolve));
      }
      shikiTokens = shiki.shikiTokens;
    })
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

/**
 * The lines of a file as coloured tokens. The text of a file of the sample project as it was
 * written has the colours the build gave it, and so has the root `package.json` as the tour writes
 * it. Any other text is coloured once `loadHighlighter` is
 * done, and is plain until then.
 */
export function highlight(path: string, text: string): Token[][] {
  const builtTokens =
    originalTexts.get(path) === text
      ? buildTimeTokens[path]
      : path === "package.json"
        ? buildTimeTourTokens[text]
        : undefined;
  return builtTokens ?? shikiTokens?.(path, text) ?? plainTokens(text);
}

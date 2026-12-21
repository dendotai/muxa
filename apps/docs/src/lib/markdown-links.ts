import { basePath } from "../../base-path.ts";

/** The path of a page's Markdown copy, as fumadocs' `llms()` serves it */
export const markdownCopyPath = (url: string) =>
  url === "/" ? "/index.md" : `${url.replace(/\/$/, "")}.md`;

/**
 * A page links another by its path on the site (`/reference/cli#dep`), which the router puts under the base path; a
 * Markdown copy has no router, so its links go to the other page's Markdown copy, as `llms.txt` does.
 */
export function linkMarkdownCopies(markdown: string): string {
  let inCode = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
      if (inCode) return line;
      return line.replace(
        /\]\((\/[^)#\s]*)(#[^)\s]*)?\)/g,
        (_, path: string, anchor = "") => `](${basePath}${markdownCopyPath(path)}${anchor})`,
      );
    })
    .join("\n");
}

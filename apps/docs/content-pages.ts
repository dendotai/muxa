// The pages of `content/docs`, read from the files: the build prerenders each one's Markdown copy, and the e2e test checks each one.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const docsDir = join(import.meta.dirname, "content/docs");

function frontmatterTitle(source: string): string {
  const frontmatter = source.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const title = frontmatter.match(/^title:\s*(.+?)\s*$/m)?.[1] ?? "";
  return title.replace(/^(["'])(.*)\1$/, "$2");
}

export const contentPages = readdirSync(docsDir, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".mdx"))
  .map((file) => ({
    url: `/${file.replace(/\.mdx$/, "")}`.replace(/\/index$/, "") || "/",
    title: frontmatterTitle(readFileSync(join(docsDir, file), "utf8")),
  }));

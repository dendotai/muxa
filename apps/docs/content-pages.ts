// The pages of `content/docs`, read from the files: the build prerenders each one's Markdown copy, and the e2e test checks each one.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const docsDir = join(import.meta.dirname, "content/docs");

function frontmatterTitle(source: string): string {
  // Each page has one: fumadocs-mdx fails the build on a page with no title
  const [, , title] = source.match(
    /^---\n(?:.*\n)*?title:\s*(["']?)(.+?)\1\s*\n/,
  ) as RegExpMatchArray;
  return title as string;
}

export const contentPages = readdirSync(docsDir, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".mdx"))
  .map((file) => ({
    url: `/${file.replace(/\.mdx$/, "")}`.replace(/\/index$/, "") || "/",
    title: frontmatterTitle(readFileSync(join(docsDir, file), "utf8")),
  }));

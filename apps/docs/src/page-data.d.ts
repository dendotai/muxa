declare module "virtual:page-data" {
  import type { Root } from "fumadocs-core/page-tree";

  export const pageTree: Root;
  /** By page URL, `/` for the Introduction */
  export const pages: Record<string, { path: string; title: string; description?: string }>;
}

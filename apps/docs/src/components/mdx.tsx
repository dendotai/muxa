import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { OptionsTable } from "./options-table";

export function useMDXComponents(components?: MDXComponents) {
  return { ...defaultMdxComponents, OptionsTable, ...components } satisfies MDXComponents;
}

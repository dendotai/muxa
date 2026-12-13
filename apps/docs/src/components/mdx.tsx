import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { InSimulator, InSimulatorHeader } from "./in-simulator";
import { OptionsTable } from "./options-table";
import { SimulatedScreen } from "./simulated-screen";

export function useMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    InSimulator,
    InSimulatorHeader,
    OptionsTable,
    SimulatedScreen,
    ...components,
  } satisfies MDXComponents;
}

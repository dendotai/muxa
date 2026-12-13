import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { CommandExplainer } from "./command-explainer";
import { InSimulator, InSimulatorHeader } from "./in-simulator";
import { OptionsTable } from "./options-table";
import { SimulatedScreen } from "./simulated-screen";

export function useMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    CommandExplainer,
    InSimulator,
    InSimulatorHeader,
    OptionsTable,
    SimulatedScreen,
    Tab,
    Tabs,
    ...components,
  } satisfies MDXComponents;
}

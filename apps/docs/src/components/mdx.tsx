import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { CommandExplainer } from "./command-explainer";
import { InSimulator, InSimulatorHeader } from "./in-simulator";
import { InlineCode } from "./inline-code";
import { OptionsTable } from "./options-table";
import { PackageManagerCode, PackageManagerTabs, Tab, Tabs } from "./package-manager-tabs";
import { SimulatedScreen } from "./simulated-screen";

export function useMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    code: InlineCode,
    CommandExplainer,
    InSimulator,
    InSimulatorHeader,
    OptionsTable,
    PackageManagerCode,
    PackageManagerTabs,
    SimulatedScreen,
    Tab,
    Tabs,
    ...components,
  } satisfies MDXComponents;
}

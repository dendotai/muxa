import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { CommandExplainer } from "./CommandExplainer";
import { InlineCode } from "./InlineCode";
import { InSimulator, InSimulatorHeader } from "./InSimulator";
import { OptionsTable } from "./OptionsTable";
import { PackageManagerCode, PackageManagerTabs, Tab, Tabs } from "./PackageManagerTabs";
import { SimulatedScreen } from "./SimulatedScreen";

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

import { asMarkdown } from "fumadocs-core/server";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { ComponentProps, ReactNode } from "react";
import { OptionsTable, type OptionsTableProps } from "@/components/options-table";
import type { PackageManagerCode, TabProps } from "@/components/package-manager-tabs";

/** A component's Markdown form: the copy shows a component that never calls `asMarkdown()` as its JSX tag */
const markdownForm =
  <Props,>(render: (props: Props) => ReactNode) =>
  (props: Props) => {
    asMarkdown();
    return render(props);
  };

/** The components of `@/components/mdx`, in their Markdown form */
export const markdownComponents = {
  ...defaultMdxComponents,
  // The screen is drawn and played; the page's text says what it shows
  SimulatedScreen: markdownForm(() => null),
  CommandExplainer: markdownForm(
    ({ command }: { command: string }) => `\n\`\`\`bash\n${command}\n\`\`\`\n\n`,
  ),
  InSimulator: markdownForm(({ has = false }: { has?: boolean }) => (has ? "Yes" : "No")),
  InSimulatorHeader: markdownForm(() => "In the simulator"),
  OptionsTable: markdownForm(({ group }: OptionsTableProps) =>
    OptionsTable({ group, elements: { Table: "table", Code: "code" } }),
  ),
  Tabs: markdownForm(({ children }: { children: ReactNode }) => children),
  PackageManagerTabs: markdownForm(({ children }: { children: ReactNode }) => children),
  // The copy has no switch, so a command that the build wrote for each package manager shows its npm form alone
  PackageManagerCode: markdownForm(({ npm }: ComponentProps<typeof PackageManagerCode>) => (
    <code>{npm}</code>
  )),
  Tab: markdownForm(({ value, commandOf, children }: TabProps) => {
    if (commandOf) return commandOf === "npm" ? children : null;
    return (
      <>
        <p>
          <strong>{value}</strong>
        </p>
        {children}
      </>
    );
  }),
} satisfies MDXComponents;

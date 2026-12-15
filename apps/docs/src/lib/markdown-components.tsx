import { asMarkdown } from "fumadocs-core/server";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { ReactNode } from "react";
import { OptionsTable, type OptionsTableProps } from "@/components/options-table";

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
  Tab: markdownForm(({ value, children }: { value: string; children: ReactNode }) => (
    <>
      <p>
        <strong>{value}</strong>
      </p>
      {children}
    </>
  )),
} satisfies MDXComponents;

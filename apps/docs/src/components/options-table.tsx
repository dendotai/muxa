import { type MuxaOption, OPTIONS } from "@den-ai/muxa/parser";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { ElementType } from "react";
import { InlineCode } from "./inline-code";

/** The page's table scrolls inside its own box when it is wider than the screen */
const pageElements = { Table: defaultMdxComponents.table, Code: InlineCode };

export interface OptionsTableProps {
  group: MuxaOption["group"];
  /** The Markdown copy of the page takes plain HTML elements, because it shows a component as its JSX tag */
  elements?: { Table: ElementType; Code: ElementType };
}

/** The heading of each option's details on the CLI reference sets this id by hand (`[#dep]`); the e2e test checks that each one exists */
const optionAnchor = (option: MuxaOption) => option.long.slice(2);

/** The rows of one `muxa --help` section, so the page and the help text never drift */
export function OptionsTable({ group, elements = pageElements }: OptionsTableProps) {
  const { Table, Code } = elements;
  return (
    <Table>
      <thead>
        <tr>
          <th>Option</th>
          <th>Arguments</th>
          <th>Description</th>
        </tr>
      </thead>
      <tbody>
        {OPTIONS.filter((option) => option.group === group).map((option) => (
          <tr key={option.long}>
            <td>
              <a href={`#${optionAnchor(option)}`}>
                {option.short ? (
                  <>
                    <Code>{option.short}</Code>,{" "}
                  </>
                ) : null}
                <Code>{option.long}</Code>
              </a>
            </td>
            <td>{option.argument ? <Code>{option.argument}</Code> : null}</td>
            <td>{option.description}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

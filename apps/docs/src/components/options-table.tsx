import { type MuxaOption, OPTIONS } from "@den-ai/muxa/parser";
import defaultMdxComponents from "fumadocs-ui/mdx";

// Scrolls inside its own box when it is wider than the screen
const Table = defaultMdxComponents.table;

/** The heading of each option's details on the CLI reference sets this id by hand (`[#dep]`); the e2e test checks that each one exists */
const optionAnchor = (option: MuxaOption) => option.long.slice(2);

/** The rows of one `muxa --help` section, so the page and the help text never drift */
export function OptionsTable({ group }: { group: MuxaOption["group"] }) {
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
              {/* A narrow column wraps between the two forms, never inside `--command` */}
              <a href={`#${optionAnchor(option)}`}>
                {option.short ? (
                  <>
                    <code className="whitespace-nowrap">{option.short}</code>,{" "}
                  </>
                ) : null}
                <code className="whitespace-nowrap">{option.long}</code>
              </a>
            </td>
            <td>{option.argument ? <code>{option.argument}</code> : null}</td>
            <td>{option.description}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

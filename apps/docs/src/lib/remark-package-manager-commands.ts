import { packageManagers } from "./package-manager";
import { blockFor, commandFor, hasCommand } from "./package-manager-commands";

/** The parts of a Markdown node that this plugin reads and writes */
interface Node {
  type: string;
  value?: string;
  lang?: string | null;
  meta?: string | null;
  children?: Node[];
}

const element = (
  type: string,
  name: string,
  attributes: Record<string, string>,
  children: Node[],
) => ({
  type,
  name,
  attributes: Object.entries(attributes).map(([key, value]) => ({
    type: "mdxJsxAttribute",
    name: key,
    value,
  })),
  children,
});

/**
 * Writes each npm command of a page, in a code block and in a sentence, once per package manager,
 * so the switch in the top bar picks it. Fumadocs' `remarkNpm` does this for a block of npm commands
 * alone, and leaves `npm run dev` inside a muxa command.
 */
export function remarkPackageManagerCommands() {
  return (tree: Node) => convertChildren(tree);
}

function convertChildren(parent: Node): void {
  parent.children?.forEach((node, index) => {
    const converted = convert(node);
    if (converted) parent.children?.splice(index, 1, converted);
    else convertChildren(node);
  });
}

function convert({ type, value = "", lang, meta }: Node): Node | undefined {
  if (!hasCommand(value)) return undefined;
  if (type === "code") {
    return element(
      "mdxJsxFlowElement",
      "PackageManagerTabs",
      {},
      packageManagers.map(([manager, label]) =>
        element("mdxJsxFlowElement", "Tab", { value: label, commandOf: manager }, [
          { type, lang, meta, value: blockFor(manager, value) },
        ]),
      ),
    );
  }
  if (type === "inlineCode") {
    const texts = packageManagers.map(([manager]) => [manager, commandFor(manager, value)]);
    return element("mdxJsxTextElement", "PackageManagerCode", Object.fromEntries(texts), []);
  }
  return undefined;
}

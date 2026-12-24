import { expect, test } from "vitest";
import { remarkPackageManagerCommands } from "./remark-package-manager-commands";

type Node = { type: string; [key: string]: unknown };
type Tree = Parameters<ReturnType<typeof remarkPackageManagerCommands>>[0];
const paragraph = (...children: Node[]) => ({ type: "paragraph", children });
const root = (...children: Node[]) => ({ type: "root", children });
const attribute = (name: string, value: string) => ({ type: "mdxJsxAttribute", name, value });

function convert(tree: ReturnType<typeof root>) {
  remarkPackageManagerCommands()(tree as Tree);
  return tree;
}

test("writes a block of an npm command as a tab for each package manager, in the block's language", () => {
  const block = (value: string) => ({ type: "code", lang: "bash", meta: 'title="web"', value });
  const tab = (label: string, manager: string, command: string) => ({
    type: "mdxJsxFlowElement",
    name: "Tab",
    attributes: [attribute("value", label), attribute("commandOf", manager)],
    children: [block(command)],
  });
  expect(convert(root(block("npm run dev")))).toEqual(
    root({
      type: "mdxJsxFlowElement",
      name: "PackageManagerTabs",
      attributes: [],
      children: [
        tab("Bun", "bun", "bun run dev"),
        tab("pnpm", "pnpm", "pnpm run dev"),
        tab("npm", "npm", "npm run dev"),
        tab("Yarn", "yarn", "yarn run dev"),
      ],
    }),
  );
});

test("writes an npm command in a sentence once per package manager, at any depth", () => {
  const code = { type: "inlineCode", value: "npm run dev" };
  expect(convert(root({ type: "list", children: [paragraph(code)] }))).toEqual(
    root({
      type: "list",
      children: [
        paragraph({
          type: "mdxJsxTextElement",
          name: "PackageManagerCode",
          attributes: [
            attribute("bun", "bun run dev"),
            attribute("pnpm", "pnpm run dev"),
            attribute("npm", "npm run dev"),
            attribute("yarn", "yarn run dev"),
          ],
          children: [],
        }),
      ],
    }),
  );
});

test("leaves other code, and an npm command in plain text, as they are", () => {
  const tree = () =>
    root(
      paragraph(
        { type: "inlineCode", value: "muxa logs web" },
        { type: "text", value: "npm run dev" },
        { type: "break" },
      ),
    );
  expect(convert(tree())).toEqual(tree());
});

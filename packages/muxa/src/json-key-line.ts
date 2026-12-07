import { findNodeAtLocation, parseTree } from "jsonc-parser/lib/esm/main.js";

/** The 1-based line of the top-level `key` of a JSON or JSONC text, or undefined when it has none */
export function topLevelKeyLine(content: string, key: string): number | undefined {
  const tree = parseTree(content, [], { allowTrailingComma: true });
  // The value's parent is the property node, which starts at the key
  const keyOffset = tree && findNodeAtLocation(tree, [key])?.parent?.offset;
  return keyOffset === undefined ? undefined : content.slice(0, keyOffset).split("\n").length;
}

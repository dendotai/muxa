// No Node.js import: the `--dep` check that `@den-ai/muxa/parser` exports uses it, and a browser loads that export

/** `a`, `a and b`, `a, b and c` */
export function listText(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

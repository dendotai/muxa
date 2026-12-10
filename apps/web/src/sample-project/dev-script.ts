type DevScript = { value: string; start: number; end: number };

type Place = "root" | "scripts" | "dev" | "other";

/** The `scripts.dev` string of a `package.json` text, with where its JSON string is in the text. */
function devScript(text: string): DevScript | undefined {
  let value: unknown;
  try {
    const parsed: unknown = JSON.parse(text);
    const scripts: unknown =
      typeof parsed === "object" && parsed !== null && "scripts" in parsed
        ? parsed.scripts
        : undefined;
    value =
      typeof scripts === "object" && scripts !== null && "dev" in scripts ? scripts.dev : undefined;
  } catch {
    return undefined;
  }
  if (typeof value !== "string") return undefined;

  // The text is valid JSON from here on, so the scanner checks no syntax.
  let at = 0;
  let found: { start: number; end: number } | undefined;
  const skipSpace = () => {
    while (/\s/.test(text.charAt(at))) at++;
  };
  const skipString = () => {
    const start = at++;
    while (at < text.length && text[at] !== '"') at += text[at] === "\\" ? 2 : 1;
    return { start, end: ++at };
  };
  const skipValue = (place: Place) => {
    skipSpace();
    const first = text[at];
    if (first === '"') {
      const span = skipString();
      // A key that repeats: the last one counts, as for `JSON.parse`.
      if (place === "dev") found = span;
    } else if (first === "{" || first === "[") {
      const close = first === "{" ? "}" : "]";
      at++;
      for (skipSpace(); at < text.length && text[at] !== close; skipSpace()) {
        let inside: Place = "other";
        if (first === "{") {
          const { start, end } = skipString();
          const key: unknown = JSON.parse(text.slice(start, end));
          if (place === "root" && key === "scripts") inside = "scripts";
          if (place === "scripts" && key === "dev") inside = "dev";
          skipSpace();
          at++;
        }
        skipValue(inside);
        skipSpace();
        if (text[at] === ",") at++;
      }
      at++;
    } else {
      while (at < text.length && !/[\s,\]}]/.test(text.charAt(at))) at++;
    }
  };
  skipValue("root");

  if (!found || JSON.parse(text.slice(found.start, found.end)) !== value) return undefined;
  return { value, ...found };
}

/**
 * The root `dev` script of a `package.json` text, as a shell gets it. Undefined while the text is
 * no valid JSON or has no `scripts.dev` string.
 */
export function readDevScript(packageJson: string): string | undefined {
  return devScript(packageJson)?.value;
}

/** Where the root `dev` script stands in a `package.json` text, as a JSON string with its quotes. */
export function devScriptPlace(packageJson: string): { start: number; end: number } | undefined {
  const script = devScript(packageJson);
  return script && { start: script.start, end: script.end };
}

/**
 * A command as a JSON string. Its double quotes become single quotes, as a person writes a script,
 * when that keeps its meaning for a shell: it holds no single quote and no backslash.
 */
export function devScriptJson(command: string): string {
  return JSON.stringify(/['\\]/.test(command) ? command : command.replaceAll('"', "'"));
}

/**
 * The `package.json` text with the command as its `dev` script; every other character stays.
 * Undefined while `readDevScript` gives nothing.
 */
export function writeDevScript(packageJson: string, command: string): string | undefined {
  const script = devScript(packageJson);
  if (!script) return undefined;
  return (
    packageJson.slice(0, script.start) + devScriptJson(command) + packageJson.slice(script.end)
  );
}

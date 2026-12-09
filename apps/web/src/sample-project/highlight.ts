export type TokenKind =
  | "key"
  | "string"
  | "number"
  | "literal"
  | "comment"
  | "keyword"
  | "tag"
  | "punctuation";

export type Token = { text: string; kind?: TokenKind };

// Each pattern is sticky: it is tried at one place in a line, the first that matches wins.
type Rule = [kind: TokenKind, pattern: RegExp];

const doubleQuoted = String.raw`"(?:[^"\\]|\\.)*"`;
const singleQuoted = String.raw`'(?:[^'\\]|\\.)*'`;
const number = String.raw`-?\b\d+(?:\.\d+)?\b`;

const jsonRules: Rule[] = [
  // A string before a colon is a key.
  ["key", new RegExp(String.raw`${doubleQuoted}(?=\s*:)`, "y")],
  ["string", new RegExp(doubleQuoted, "y")],
  ["number", new RegExp(number, "y")],
  ["literal", /\b(?:true|false|null)\b/y],
  ["punctuation", /[{}[\],:]/y],
];

const scriptRules: Rule[] = [
  ["comment", /\/\/.*/y],
  ["string", new RegExp(`${doubleQuoted}|${singleQuoted}|\`(?:[^\`\\\\]|\\\\.)*\``, "y")],
  [
    "keyword",
    /\b(?:as|async|await|class|const|default|else|export|extends|for|from|function|if|import|in|interface|let|new|of|return|type|typeof)\b/y,
  ],
  ["literal", /\b(?:true|false|null|undefined)\b/y],
  ["number", new RegExp(number, "y")],
];

// A name after `</` is a tag, and so is one after `<`, unless the `<` follows a name or a bracket, where it opens type arguments or compares.
const tagRule: Rule = ["tag", /(?:(?<=<\/)|(?<=(?<![\w)\]])<))[A-Za-z][\w.]*/y];

function scan(line: string, rules: Rule[]): Token[] {
  const tokens: Token[] = [];
  let plain = "";
  let at = 0;
  while (at < line.length) {
    let found: Token | undefined;
    for (const [kind, pattern] of rules) {
      pattern.lastIndex = at;
      const text = pattern.exec(line)?.[0];
      if (text) {
        found = { text, kind };
        break;
      }
    }
    if (!found) {
      plain += line.charAt(at);
      at += 1;
      continue;
    }
    if (plain) tokens.push({ text: plain });
    plain = "";
    tokens.push(found);
    at += found.text.length;
  }
  if (plain) tokens.push({ text: plain });
  return tokens;
}

// The indent, a list dash, a key with its colon, a value, a comment: every part but the indent may be absent.
const yamlLine =
  /^(\s*)(-(?=\s|$))?(\s*)(?:([^\s#"'-][^:#]*?)(:)(?=\s|$))?(\s*)("[^"]*"|'[^']*'|[^#]*?)(\s*)((?<=^|\s)#.*)?$/;

function yamlValueKind(value: string): TokenKind {
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return "number";
  if (/^(?:true|false|null|~)$/.test(value)) return "literal";
  return "string";
}

function yamlTokens(line: string): Token[] {
  const match = yamlLine.exec(line);
  if (!match) return [{ text: line }];
  const [, indent, dash, afterDash, key, colon, beforeValue, value, beforeComment, comment] = match;
  const tokens: Token[] = [
    { text: indent ?? "" },
    { text: dash ?? "", kind: "punctuation" },
    { text: afterDash ?? "" },
    { text: key ?? "", kind: "key" },
    { text: colon ?? "", kind: "punctuation" },
    { text: beforeValue ?? "" },
    { text: value ?? "", kind: yamlValueKind(value ?? "") },
    { text: beforeComment ?? "" },
    { text: comment ?? "", kind: "comment" },
  ];
  return tokens.filter(({ text }) => text !== "");
}

/**
 * The lines of a file as coloured tokens, by the file type in its path. A file type it does not
 * know comes back as plain lines.
 */
export function highlight(path: string, text: string): Token[][] {
  const type = path.slice(path.lastIndexOf(".") + 1);
  const tokens = (line: string): Token[] => {
    switch (type) {
      case "json":
        return scan(line, jsonRules);
      case "yaml":
      case "yml":
        return yamlTokens(line);
      case "ts":
        return scan(line, scriptRules);
      case "tsx":
        return scan(line, [tagRule, ...scriptRules]);
      default:
        return line === "" ? [] : [{ text: line }];
    }
  };
  return text.split("\n").map(tokens);
}

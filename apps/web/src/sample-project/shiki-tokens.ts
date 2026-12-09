import { createHighlighterCoreSync } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import json from "shiki/langs/json.mjs";
import tsx from "shiki/langs/tsx.mjs";
import typescript from "shiki/langs/typescript.mjs";
import yaml from "shiki/langs/yaml.mjs";
import theme from "shiki/themes/github-dark-default.mjs";
import { plainTokens, type Token } from "./token";

const highlighter = createHighlighterCoreSync({
  themes: [theme],
  langs: [json, yaml, typescript, tsx],
  engine: createJavaScriptRegexEngine(),
});

const languageOfFileType: Partial<Record<string, string>> = {
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  ts: "typescript",
  tsx: "tsx",
};

const themeTextColor = highlighter.getTheme(theme).fg.toLowerCase();

/**
 * The lines of a file as tokens in the theme's colours, by the file type in its path. A file type
 * with no grammar comes back as plain lines.
 */
export function shikiTokens(path: string, text: string): Token[][] {
  const lang = languageOfFileType[path.slice(path.lastIndexOf(".") + 1)];
  if (!lang) return plainTokens(text);
  return highlighter.codeToTokensBase(text, { lang, theme }).map((line) => {
    const tokens: Token[] = [];
    for (const { content, color: themeColor } of line) {
      // The theme's own text colour and the colour of blank text give way to the page's text colour.
      const color =
        themeColor && content.trim() !== "" && themeColor.toLowerCase() !== themeTextColor
          ? themeColor.toLowerCase()
          : undefined;
      const last = tokens.at(-1);
      if (last && last.color === color) last.text += content;
      else tokens.push(color ? { text: content, color } : { text: content });
    }
    return tokens;
  });
}

/** A run of a line's text. A token with no colour takes the colour of the page's text. */
export type Token = { text: string; color?: string };

/** The lines of a text with no colours. */
export function plainTokens(text: string): Token[][] {
  return text.split("\n").map((line) => (line === "" ? [] : [{ text: line }]));
}

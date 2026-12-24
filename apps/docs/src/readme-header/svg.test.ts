import { describe, expect, test } from "vitest";
import { headerInput } from "./readme-command";
import { headerSvg } from "./svg";

const command = `muxa -s api dev -s web dev -c "docker compose up postgres" db`;
const { script, words } = headerInput(command);
const svg = headerSvg(script, words, "Rk9OVA==");

describe("headerSvg", () => {
  test("draws each character of the command and each tab name, and names them for a screen reader", () => {
    const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]);
    for (const char of command.replaceAll(" ", ""))
      expect(texts).toContain(char.replaceAll('"', "&quot;"));
    for (const process of script.processes) expect(texts).toContain(process.tabName);
    expect(svg).toContain(`aria-label="A terminal runs muxa -s api dev`);
  });

  test("colours the command's words by kind, as the command explainer does", () => {
    const classOf = (char: string) =>
      svg.match(new RegExp(`class="c-([\\w-]+)">${char}</text>`))?.[1];
    expect(classOf("x")).toBe("program");
    expect(classOf("-")).toBe("flag");
  });

  test("stops on a colour of the screen that has no light one", () => {
    const [first, ...others] = script.processes;
    const purple = { tabName: "x", lines: [[{ text: "x", color: "#800080" }]] };
    expect(first).toBeDefined();
    expect(() => headerSvg({ ...script, processes: [purple, ...others] }, words, "")).toThrow(
      "the header has no light colour for #800080",
    );
  });

  test("follows the reader's colour scheme and reduced motion, with the embedded font", () => {
    expect(svg).toContain("@media (prefers-color-scheme:dark)");
    expect(svg).toContain("@media (prefers-reduced-motion:reduce)");
    expect(svg).toContain("src:url(data:font/woff2;base64,Rk9OVA==)");
  });
});

// Writes `public/readme-header.svg`, the animated header of the root README and the Introduction
// page, from the README's example command. The site serves it at `<base path>/readme-header.svg`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { headerInput, readmeCommand } from "@/readme-header/readme-command";
import { headerSvg } from "@/readme-header/svg";

const appDir = join(import.meta.dirname, "..");
const readme = readFileSync(join(appDir, "../../README.md"), "utf8");
const font = readFileSync(
  fileURLToPath(
    import.meta.resolve("@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2"),
  ),
).toString("base64");

const { script, words } = headerInput(readmeCommand(readme));
mkdirSync(join(appDir, "public"), { recursive: true });
writeFileSync(join(appDir, "public/readme-header.svg"), headerSvg(script, words, font));

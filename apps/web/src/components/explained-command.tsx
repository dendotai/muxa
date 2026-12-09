import type { CSSProperties, ReactNode } from "react";

type WordKind = "program" | "flag" | "package" | "run" | "tab-name";

// Each word of the muxa command, in order, with what it does.
const words: { text: string; kind: WordKind; does: ReactNode }[] = [
  { text: "muxa", kind: "program", does: "Runs each command as its own process, side by side." },
  { text: "-s", kind: "flag", does: "Runs a script of a package." },
  { text: "api", kind: "package", does: "The package." },
  {
    text: "dev",
    kind: "run",
    does: (
      <>
        The script. Its tab name is <code>api:dev</code>.
      </>
    ),
  },
  { text: "-s", kind: "flag", does: "A second script." },
  { text: "web", kind: "package", does: "The package." },
  {
    text: "dev",
    kind: "run",
    does: (
      <>
        The script. Its tab name is <code>web:dev</code>.
      </>
    ),
  },
  { text: "-c", kind: "flag", does: "Runs any command." },
  { text: '"docker compose up postgres"', kind: "run", does: "The command, in quotes." },
  { text: "db", kind: "tab-name", does: "Its tab name." },
];

const prompt = "$ ";

// Where each word's middle is on the command line, counted in characters: every character of a monospace typeface is as wide as the next, so the styles place each line from this number alone.
const middles = words.reduce<number[]>((found, { text }, index) => {
  const before = words.slice(0, index).reduce((sum, word) => sum + word.text.length + 1, 0);
  found.push(prompt.length + before + text.length / 2);
  return found;
}, []);

const at = (index: number) => ({ "--middle": middles[index] }) as CSSProperties;

export function ExplainedCommand() {
  return (
    <section className="explained">
      <p className="command">
        <span className="prompt">{prompt}</span>
        {words.map(({ text, kind }, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the list is fixed, and a word repeats
          <span key={index}>
            {index > 0 && " "}
            <span className="word" data-kind={kind}>
              {text}
            </span>
          </span>
        ))}
      </p>
      {/* The last word's row is the top one, so each line runs straight down and meets no text. */}
      <ol className="word-rows">
        {words.map(({ text, kind, does }, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the list is fixed, and a word repeats
          <li key={index} className="word-row" data-kind={kind} style={at(index)}>
            {words.slice(0, index).map((earlier, earlierIndex) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the list is fixed, and a word repeats
                key={earlierIndex}
                className="word-line"
                data-kind={earlier.kind}
                style={at(earlierIndex)}
              />
            ))}
            <span className="word-line-end" />
            <span className="word-does">
              <span className="word-again">{text}</span>
              {does}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

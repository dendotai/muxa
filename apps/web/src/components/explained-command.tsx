import type { CSSProperties, ReactNode } from "react";

type WordKind = "program" | "flag" | "package" | "run" | "tab-name";

// Each word of the muxa command, in order, with what it does. A word with no text is not explained.
const words: { text: string; kind: WordKind; does?: ReactNode }[] = [
  { text: "muxa", kind: "program" },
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

// The widest text beside the command, in characters of the command's size, on each side.
const leftRoom = 24;
const rightRoom = 18;
const commandLength = prompt.length + words.reduce((sum, { text }) => sum + text.length + 1, -1);

// Where each word's middle is in the figure, counted in characters: every character of a monospace typeface is as wide as the next, so the styles place each line from this number alone.
const middles = words.map(({ text }, index) => {
  const before = words.slice(0, index).reduce((sum, word) => sum + word.text.length + 1, 0);
  return leftRoom + prompt.length + before + text.length / 2;
});

const at = (index: number) => ({ "--middle": middles[index] }) as CSSProperties;

// The explained words of the first half take their texts on the left, the others on the right. A row holds one word of each half, the outer words first, so each line runs straight down between the two texts of every row it passes.
const explained = words.flatMap(({ does }, index) => (does ? [index] : []));
const half = explained[Math.ceil(explained.length / 2)] ?? words.length;
const rows = explained
  .filter((index) => index < half)
  .map((left, row) => {
    const right = explained[explained.length - 1 - row];
    return { left, right: right !== undefined && right >= half ? right : undefined };
  });

function Text({ index, side }: { index: number; side: "left" | "right" }) {
  const word = words[index];
  if (!word?.does) return null;
  return (
    <>
      <span className="word-line-end" data-side={side} data-kind={word.kind} style={at(index)} />
      <span className="word-text" data-side={side} style={at(index)}>
        <span className="word-does">{word.does}</span>
      </span>
    </>
  );
}

export function ExplainedCommand() {
  return (
    <section className="explained">
      <div
        className="explained-figure"
        style={
          {
            "--width": leftRoom + commandLength + rightRoom,
            "--left-room": leftRoom,
          } as CSSProperties
        }
      >
        <p className="command">
          <span className="prompt">{prompt}</span>
          {words.map(({ text, kind, does }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is fixed, and a word repeats
            <span key={index}>
              {index > 0 && " "}
              <span className="word" data-kind={kind} data-explained={does ? "" : undefined}>
                {text}
              </span>
            </span>
          ))}
        </p>
        <div className="word-rows">
          {rows.map(({ left, right }) => (
            <div key={left} className="word-row">
              {words.map(({ kind }, index) =>
                (index > left && index < half) ||
                (right !== undefined && index >= half && index < right) ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list is fixed, and a word repeats
                  <span key={index} className="word-line" data-kind={kind} style={at(index)} />
                ) : null,
              )}
              <Text index={left} side="left" />
              {right !== undefined && <Text index={right} side="right" />}
            </div>
          ))}
        </div>
      </div>
      {/* The same texts in the command's order, for a page too narrow for the figure. */}
      <ol className="word-list">
        {words.map(({ text, kind, does }, index) =>
          does ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is fixed, and a word repeats
            <li key={index}>
              <span className="word" data-kind={kind}>
                {text}
              </span>
              <span className="word-does">{does}</span>
            </li>
          ) : null,
        )}
      </ol>
    </section>
  );
}

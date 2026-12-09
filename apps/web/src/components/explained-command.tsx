import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";

type WordKind = "program" | "flag" | "package" | "run" | "tab-name";

// Each word of the muxa command, in order, with what it does.
const words: { text: string; kind: WordKind; does: ReactNode }[] = [
  {
    text: "muxa",
    kind: "program",
    does: "Runs each command that follows as its own process, side by side in one terminal.",
  },
  { text: "-s", kind: "flag", does: "Runs a script of a package: the package, then the script." },
  { text: "api", kind: "package", does: "The package. muxa finds its directory in the workspace." },
  {
    text: "dev",
    kind: "run",
    does: (
      <>
        The script, from the <code>package.json</code> of <code>api</code>. The tab name is{" "}
        <code>api:dev</code>.
      </>
    ),
  },
  { text: "-s", kind: "flag", does: "A second script, as its own process." },
  { text: "web", kind: "package", does: "The package." },
  {
    text: "dev",
    kind: "run",
    does: (
      <>
        The script of <code>web</code>. The tab name is <code>web:dev</code>.
      </>
    ),
  },
  { text: "-c", kind: "flag", does: "Runs any command." },
  {
    text: '"docker compose up postgres"',
    kind: "run",
    does: "The command, in quotes, so that it is one word.",
  },
  {
    text: "db",
    kind: "tab-name",
    does: "The tab name of the process. Without it, the tab name is the command.",
  },
];

// The distance between two lines where they run side by side.
const lineGap = 8;
// The space each side of the lines, between the command and the boxes, and between the boxes and the lines beside them.
const lineMargin = 12;

type Line = { path: string; endX: number; endY: number };

// One line per word, from under the word to the right side of its box. A later word takes a higher run and an outer column, so no two lines cross.
function measureLines(root: HTMLElement): Line[] {
  const origin = root.getBoundingClientRect();
  const wordRects = [...root.querySelectorAll("[data-word]")].map((el) =>
    el.getBoundingClientRect(),
  );
  const boxRects = [...root.querySelectorAll("[data-box]")].map((el) => el.getBoundingClientRect());
  const first = wordRects[0];
  // A command that wraps has words above other words, and a line from an upper word would cross them.
  if (!first || wordRects.some((rect) => rect.top !== first.top)) return [];
  const runsTop = first.bottom - origin.top + lineMargin;
  return wordRects.flatMap((word, index) => {
    const box = boxRects[index];
    if (!box) return [];
    const startX = word.left + word.width / 2 - origin.left;
    const startY = word.bottom - origin.top;
    const runY = runsTop + (wordRects.length - 1 - index) * lineGap;
    const columnX = box.right - origin.left + lineMargin + index * lineGap;
    const endX = box.right - origin.left;
    const endY = box.top + box.height / 2 - origin.top;
    return [{ path: `M${startX} ${startY}V${runY}H${columnX}V${endY}H${endX}`, endX, endY }];
  });
}

export function ExplainedCommand() {
  const root = useRef<HTMLElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [marked, setMarked] = useState<number>();

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => setLines(measureLines(element));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const mark = (index: number) => ({
    "data-marked": marked === index || undefined,
    onPointerEnter: () => setMarked(index),
    onPointerLeave: () => setMarked(undefined),
  });

  return (
    <section
      className="explained"
      ref={root}
      style={
        { "--lines-room": `${lineMargin * 2 + (words.length - 1) * lineGap}px` } as CSSProperties
      }
    >
      <p className="command">
        <span className="prompt">$ </span>
        {words.map(({ text, kind }, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the list is fixed, and a word repeats
          <span key={index}>
            {index > 0 && " "}
            <span className="word" data-word data-kind={kind} {...mark(index)}>
              {text}
            </span>
          </span>
        ))}
      </p>
      <ol className="word-boxes">
        {words.map(({ text, kind, does }, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the list is fixed, and a word repeats
          <li key={index} className="word-box" data-box data-kind={kind} {...mark(index)}>
            <span className="word-box-text">{text}</span>
            <span>{does}</span>
          </li>
        ))}
      </ol>
      <svg className="word-lines" aria-hidden="true">
        {lines.map(({ path, endX, endY }, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: one line per word, in the words' order
          <g key={index} data-kind={words[index]?.kind} data-marked={marked === index || undefined}>
            <path d={path} />
            <circle cx={endX} cy={endY} r="3" />
          </g>
        ))}
      </svg>
    </section>
  );
}

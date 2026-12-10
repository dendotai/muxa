import { useEffect, useRef } from "react";
import { prefixOf, type Stream } from "@/runners";

/**
 * The terminal while concurrently runs the sample project: every line of every program in one
 * stream, each after its prefix, scrolled to its end as a terminal that prints is.
 */
export function Terminal({ stream }: { stream: Stream }) {
  const element = useRef<HTMLDivElement>(null);
  const { lines, prompt } = stream;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new line and the prompt move the end
  useEffect(() => {
    if (element.current) element.current.scrollTop = element.current.scrollHeight;
  }, [lines, prompt]);

  return (
    <div
      className="terminal"
      ref={element}
      role="log"
      aria-label="Terminal"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a terminal takes the focus, and the keys scroll it
      tabIndex={0}
    >
      {lines.map(({ program, row }, lineIndex) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a line of the stream has no identity but its place
        <div key={lineIndex} className="terminal-line">
          {program && (
            <>
              <span className="terminal-prefix" data-program={program}>
                {prefixOf(program)}
              </span>{" "}
            </>
          )}
          {row.map((span, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a line's spans have no identity but their place
              key={index}
              style={{ color: span.color, fontWeight: span.bold ? 700 : undefined }}
            >
              {span.text}
            </span>
          ))}
        </div>
      ))}
      {prompt && (
        <div className="terminal-line">
          {"$ "}
          <span className="terminal-cursor" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

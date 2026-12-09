import { type CSSProperties, useSyncExternalStore } from "react";
import { commandLine, type Does, figureOf, prompt } from "@/command-line";

function DoesText({ does }: { does: Does }) {
  return (
    <span className="word-does">
      {does.map((part) =>
        typeof part === "string" ? part : <code key={part.code}>{part.code}</code>,
      )}
    </span>
  );
}

export function ExplainedCommand() {
  const { text, reading, started } = useSyncExternalStore(
    commandLine.subscribe,
    commandLine.get,
    commandLine.get,
  );
  const { words } = reading;
  const note =
    "error" in reading
      ? { kind: "error", text: reading.error }
      : "other" in reading
        ? { kind: "other", text: reading.other }
        : undefined;
  const { leftRoom, width, middles, half, rows } = figureOf(
    words,
    text.length,
    note && figureOf(started.words, started.text.length),
  );
  const wordEnds = words.map((word) => word.start + word.text.length);
  const at = (index: number) => ({ "--middle": middles[index] }) as CSSProperties;

  const side = (index: number | undefined, name: "left" | "right") => {
    const word = index === undefined ? undefined : words[index];
    if (index === undefined || !word?.does) return null;
    return (
      <>
        <span className="word-line-end" data-side={name} data-kind={word.kind} style={at(index)} />
        <span className="word-text" data-side={name} style={at(index)}>
          <DoesText does={word.does} />
        </span>
      </>
    );
  };

  return (
    <section className="explained">
      {/* A container query takes no custom property, so the width the figure needs is written into this rule: a narrower page shows the list. */}
      <style>{`@container (min-width: ${width}ch) { .explained-figure, .word-list { --figure-width: ${width}ch; --figure-left-room: ${leftRoom}ch; --figure-space: pre; --figure-display: block; --list-display: none; } }`}</style>
      <div className="explained-figure">
        <div className="command">
          <span className="prompt">{prompt}</span>
          <span className="command-field">
            {/* The coloured words lie under the field, whose own text is transparent, so each character typed takes the colour of its word. */}
            <span className="command-words" aria-hidden="true">
              {words.map(({ text: wordText, start, kind, does }, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a word repeats, and has no identity but its place
                <span key={index}>
                  {text.slice(wordEnds[index - 1] ?? 0, start)}
                  <span className="word" data-kind={kind} data-explained={does ? "" : undefined}>
                    {wordText}
                  </span>
                </span>
              ))}
            </span>
            <textarea
              className="command-input"
              aria-label="The muxa command"
              rows={1}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              value={text}
              onChange={(event) => commandLine.set(event.target.value.replace(/[\r\n]+/g, " "))}
              onKeyDown={(event) => {
                // The command is one line
                if (event.key === "Enter") event.preventDefault();
              }}
            />
          </span>
        </div>
        {note && (
          <p className="command-note" data-kind={note.kind} role="status">
            <span>{note.text}</span>
          </p>
        )}
        <div className="word-rows">
          {rows.map(({ left, right }) => (
            <div key={left} className="word-row">
              {words.map(({ kind, does }, index) =>
                does &&
                ((index > left && index < half) ||
                  (right !== undefined && index >= half && index < right)) ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a word repeats, and has no identity but its place
                  <span key={index} className="word-line" data-kind={kind} style={at(index)} />
                ) : null,
              )}
              {side(left, "left")}
              {side(right, "right")}
            </div>
          ))}
        </div>
      </div>
      {/* The same texts in the command's order, for a page too narrow for the figure. */}
      <ol className="word-list">
        {words.map(({ text: wordText, kind, does }, index) =>
          does ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: a word repeats, and has no identity but its place
            <li key={index}>
              <span className="word" data-kind={kind}>
                {wordText}
              </span>
              <DoesText does={does} />
            </li>
          ) : null,
        )}
      </ol>
    </section>
  );
}

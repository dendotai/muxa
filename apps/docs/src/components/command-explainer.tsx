import { type CSSProperties, useId, useState } from "react";
import { type ExplainedWord, explain, type TypedWord } from "@/command-explainer/explain";
import { type Figure, figureOf, prompt, shownGroups, shownText } from "@/command-explainer/figure";

/** Lights the word of this index, or none */
type PointAt = (index: number | undefined) => void;

const isExplained = (word: TypedWord | ExplainedWord): word is ExplainedWord =>
  "meaning" in word && word.meaning !== "" && word.group !== undefined;

/** The command with each word in the colour of its kind; the text between words as typed */
function CommandWords({ text, words }: { text: string; words: (TypedWord | ExplainedWord)[] }) {
  return words.map((word, index) => {
    const before = words[index - 1];
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: a word repeats, and has no identity but its place
      <span key={index}>
        {text.slice(before ? before.start + before.typed.length : 0, word.start)}
        <span
          className="word"
          data-kind={"kind" in word ? word.kind : undefined}
          data-explained={isExplained(word) ? "" : undefined}
          data-word={isExplained(word) ? index : undefined}
        >
          {word.typed}
        </span>
      </span>
    );
  });
}

function Rows({
  words,
  figure,
  narrow,
  point,
}: {
  words: ExplainedWord[];
  figure: Figure;
  narrow: boolean;
  point: PointAt;
}) {
  const { middles, texts, rowCount } = figure;
  const at = (index: number, edge?: number) =>
    ({ "--middle": middles[index], "--edge": edge }) as CSSProperties;
  return (
    <div className="word-rows" data-narrow={narrow || undefined} aria-hidden="true">
      {Array.from({ length: rowCount }, (_, row) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a row has no identity but its place
        <div key={row} className="word-row">
          {texts.map(({ index, row: textRow, side, edge }) => {
            const word = words[index];
            if (!word) return null;
            // A word's line runs down through every row above its own
            if (textRow > row) {
              return (
                <span
                  key={index}
                  className="word-line"
                  data-kind={word.kind}
                  data-word={index}
                  style={at(index)}
                />
              );
            }
            if (textRow < row) return null;
            return (
              <span key={index}>
                <span
                  className="word-line-end"
                  data-side={side}
                  data-kind={word.kind}
                  data-word={index}
                  style={at(index, edge)}
                />
                <span
                  className="word-text"
                  data-side={side}
                  data-word={index}
                  style={at(index, edge)}
                  onPointerEnter={() => point(index)}
                  onPointerLeave={() => point(undefined)}
                >
                  {shownText(word)}
                </span>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/**
 * A muxa command the reader edits, with a line from each word to what it means and the tabs it
 * starts. muxa's own parser reads it, so it accepts and rejects what muxa does.
 */
export function CommandExplainer({ command }: { command: string }) {
  const [text, setText] = useState(command);
  // The word under the pointer wins over the word at the cursor
  const [pointed, setPointed] = useState<number>();
  const [atCursor, setAtCursor] = useState<number>();
  // A selector takes the id unquoted, because the server writes a quote in a style element as an entity
  const id = `x${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const result = explain(text);
  const words = result.kind === "error" ? [] : result.words;
  const figure = figureOf(words, text.length);
  const { narrow } = figure;
  const shown = new Set(shownGroups(words).flat());
  const room = ({ width, leftRoom }: Figure) =>
    `--figure-width: ${width}ch; --figure-left-room: ${leftRoom}ch; --figure-space: pre; --figure-display: block; --word-display: inline-block; --list-display: none;`;
  const scope = `[data-explainer=${id}]`;
  // A command muxa rejects has no figure: the field and muxa's error keep the box's full width
  const sizes =
    result.kind === "error"
      ? ""
      : `${narrow ? `@container (min-width: ${narrow.width}ch) { ${scope} .explained-figure, ${scope} .word-list { ${room(narrow)} --narrow-display: block; } }` : ""} @container (min-width: ${figure.width}ch) { ${scope} .explained-figure, ${scope} .word-list { ${room(figure)} --wide-display: block; --narrow-display: none; } }`;
  const active = pointed ?? atCursor;
  const lit =
    active !== undefined && shown.has(active)
      ? ` ${scope} [data-word]:not([data-word="${active}"]) { opacity: 0.3; } ${scope} .word-text[data-word="${active}"], ${scope} li[data-word="${active}"] .word-text { color: var(--color-fd-foreground); }`
      : "";

  /** The explained word that holds the cursor, when it is not in a selection */
  const cursorWord = (field: HTMLTextAreaElement) => {
    if (field.selectionStart !== field.selectionEnd) return undefined;
    const at = field.selectionStart;
    const index = words.findIndex(
      (word) => word.start <= at && at <= word.start + word.typed.length,
    );
    return index >= 0 && shown.has(index) ? index : undefined;
  };

  return (
    <section className="explained not-prose" data-explainer={id}>
      {/* A container query takes no custom property, so the width each figure needs is written into these rules: the first figure where it fits, the narrow one where only it fits, and the list in a box narrower than both. The last rules light the word the reader points at and dim the others. */}
      <style>{`${sizes}${lit}`}</style>
      <div className="explained-figure">
        <div className="command">
          {/* The whole box is the field: a click on the prompt puts the cursor in the command too */}
          <label className="command-box">
            <span className="prompt">{prompt}</span>
            <span className="command-field">
              {/* The coloured words lie under the field, whose own text is transparent, so each character typed takes the colour of its word. */}
              <span className="command-words" aria-hidden="true">
                <CommandWords text={text} words={result.words} />
              </span>
              <textarea
                className="command-input"
                aria-label="A muxa command to explain"
                rows={1}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                value={text}
                onChange={(event) => setText(event.target.value.replace(/[\r\n]+/g, " "))}
                onKeyDown={(event) => {
                  // The command is one line
                  if (event.key === "Enter") event.preventDefault();
                }}
                onSelect={(event) => setAtCursor(cursorWord(event.currentTarget))}
                onBlur={() => setAtCursor(undefined)}
                // The words lie under the field, so the pointer finds its word by place
                onPointerMove={(event) => {
                  const under = document
                    .elementsFromPoint(event.clientX, event.clientY)
                    .find((element): element is HTMLElement =>
                      Boolean(element instanceof HTMLElement && element.dataset.word),
                    );
                  setPointed(under ? Number(under.dataset.word) : undefined);
                }}
                onPointerLeave={() => setPointed(undefined)}
              />
            </span>
          </label>
        </div>
        {result.kind === "error" && (
          <p className="command-note" data-kind="error" role="status">
            Error: {result.error}
          </p>
        )}
        {result.kind === "other" && (
          <p className="command-note" role="status">
            {result.does}.
          </p>
        )}
        <Rows words={words} figure={figure} narrow={false} point={setPointed} />
        {narrow && <Rows words={words} figure={narrow} narrow point={setPointed} />}
      </div>
      {/* The same texts in the command's order, for a box too narrow for the figure. */}
      <ol className="word-list">
        {words.map((word, index) =>
          shown.has(index) ? (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: a word repeats, and has no identity but its place
              key={index}
              data-word={index}
              onPointerEnter={() => setPointed(index)}
              onPointerLeave={() => setPointed(undefined)}
            >
              <span className="word" data-kind={word.kind}>
                {word.typed}
              </span>
              <span className="word-text">{shownText(word)}</span>
            </li>
          ) : null,
        )}
      </ol>
      {result.kind === "start" && (
        <p className="explained-tabs">
          Starts{" "}
          {result.tabNames.length === 1 ? "1 process" : `${result.tabNames.length} processes`}:{" "}
          {result.tabNames.map((name, index) => (
            <span key={name}>
              {index > 0 && ", "}
              <span className="word" data-kind="tab-name">
                {name}
              </span>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

import type { Word } from "@/command-line";

/**
 * The text of a command with each word in the colour of its kind. With `explained`, a word that
 * has a text on what it does is marked as one.
 */
export function CommandWords({
  text,
  words,
  explained = false,
}: {
  text: string;
  words: Word[];
  explained?: boolean;
}) {
  return words.map(({ text: wordText, start, kind, does }, index) => {
    const before = words[index - 1];
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: a word repeats, and has no identity but its place
      <span key={index}>
        {text.slice(before ? before.start + before.text.length : 0, start)}
        <span className="word" data-kind={kind} data-explained={explained && does ? "" : undefined}>
          {wordText}
        </span>
      </span>
    );
  });
}

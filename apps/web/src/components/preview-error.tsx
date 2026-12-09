import { codeFrame } from "@/sample-project/code-frame";
import type { AppError } from "@/sample-project/run-app";
import styles from "@/styles/preview-error.css?inline";
import { Icon } from "./editor-window-icons";

/** An error of the shop's script, with the text of the file that it names, if it names one. */
export type ShownError = { kind: "compile" | "runtime"; error: AppError; source?: string };

const headings = { compile: "Failed to compile", runtime: "Runtime error" };

/** The error a dev server shows over the page: what failed, where, and the lines of the file there. */
export function PreviewError({
  shown: { kind, error, source },
  onOpen,
  onClose,
}: {
  shown: ShownError;
  onOpen: (file: string, line?: number, column?: number) => void;
  onClose: () => void;
}) {
  const { message, file, line, column } = error;
  const place = [file, line, column].filter((part) => part !== undefined).join(":");
  const frame = source === undefined || line === undefined ? [] : codeFrame(source, line, column);
  const numberWidth = String(frame.at(-1)?.number ?? "").length;
  return (
    <>
      <style>{styles}</style>
      <div className="layer">
        <div className="panel" role="alert">
          <div className="heading">
            <span>{headings[kind]}</span>
            <button type="button" className="close" aria-label="Close the error" onClick={onClose}>
              <Icon name="close" />
            </button>
          </div>
          <div className="message">{message}</div>
          {file !== undefined && (
            <button type="button" className="place" onClick={() => onOpen(file, line, column)}>
              {place}
            </button>
          )}
          {frame.length > 0 && (
            <pre className="frame">
              {frame.map(({ number, text, caretAt }) => (
                <span key={number} data-failed={number === line || undefined}>
                  <span className="number">{String(number).padStart(numberWidth)} | </span>
                  {text}
                  {"\n"}
                  {caretAt !== undefined && (
                    <>
                      <span className="number">{" ".repeat(numberWidth)} | </span>
                      <span className="caret">{`${" ".repeat(caretAt)}^\n`}</span>
                    </>
                  )}
                </span>
              ))}
            </pre>
          )}
        </div>
      </div>
    </>
  );
}

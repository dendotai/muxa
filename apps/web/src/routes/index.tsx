import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { commandLine, prompt } from "@/command-line";
import { CommandWords } from "@/components/command-words";
import { EditorWindow, type EditorWindowState } from "@/components/editor-window";
import { ExplainedCommand } from "@/components/explained-command";
import { pageDemo } from "@/components/page-demo";
import { linkDevScript } from "@/sample-project/dev-script-link";
import { linkServerEdits } from "@/sample-project/server-edits-link";

export const Route = createFileRoute("/")({ component: ProductPage });

const docsUrl = `${import.meta.env.BASE_URL}docs`;

function ProductPage() {
  useEffect(() => linkDevScript(), []);
  useEffect(() => linkServerEdits(), []);
  const { text, reading } = useSyncExternalStore(
    commandLine.subscribe,
    commandLine.get,
    commandLine.get,
  );
  const [windowState, setWindowState] = useState<EditorWindowState>("closed");
  const showMeButton = useRef<HTMLButtonElement>(null);

  // The focus of a window that closes goes back to the button that opened it.
  const windowStateBefore = useRef(windowState);
  useEffect(() => {
    const closed = windowState === "closed" && windowStateBefore.current !== "closed";
    windowStateBefore.current = windowState;
    if (closed) showMeButton.current?.focus({ preventScroll: true });
  }, [windowState]);

  return (
    <>
      <div className="page" inert={windowState === "open"}>
        <div className="first-screen">
          <header className="top">
            <span className="name">muxa</span>
            <nav className="top-links">
              <a href={docsUrl}>Docs</a>
              <a href="https://github.com/dendotai/muxa">GitHub</a>
            </nav>
          </header>
          <section className="hero">
            <h1>Run your entire dev stack with one concise command.</h1>
            <p className="hero-command">
              <span className="prompt">{prompt}</span>
              <CommandWords text={text} words={reading.words} />
            </p>
            <div className="hero-actions">
              <button
                ref={showMeButton}
                type="button"
                className="show-me"
                onClick={() => {
                  setWindowState("open");
                  pageDemo.play();
                }}
              >
                <svg viewBox="0 0 10 12" width="10" height="12" aria-hidden="true">
                  <path d="M0 0l10 6-10 6z" />
                </svg>
                Show me
              </button>
              <a className="docs-link" href={docsUrl}>
                Read the docs
              </a>
            </div>
            <p className="install-command">
              <span className="prompt">$ </span>bun add -g @den-ai/muxa
            </p>
          </section>
        </div>
        <ExplainedCommand />
      </div>
      <EditorWindow state={windowState} onStateChange={setWindowState} />
    </>
  );
}

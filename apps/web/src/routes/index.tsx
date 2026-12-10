import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { commandLine, prompt } from "@/command-line";
import { CommandWords } from "@/components/command-words";
import { EditorWindow } from "@/components/editor-window";
import { ExplainedCommand } from "@/components/explained-command";
import { pageTour } from "@/components/page-tour";
import { linkDevScript } from "@/sample-project/dev-script-link";
import { linkServerEdits } from "@/sample-project/server-edits-link";

export const Route = createFileRoute("/")({ component: ProductPage });

const docsUrl = `${import.meta.env.BASE_URL}docs`;

/** The room between the header and the window that "Show me" scrolls to. */
const windowGap = 12;
const scrollTime = 400;

/** Scrolls the page to `top` in one move, or at once for a visitor who asked for reduced motion. */
function scrollPageTo(top: number) {
  const from = window.scrollY;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    window.scrollTo(0, top);
    return;
  }
  const start = performance.now();
  const move = (now: number) => {
    const part = Math.min((now - start) / scrollTime, 1);
    // Slow at both ends, as a hand moves a page
    const eased = part < 0.5 ? 2 * part * part : 1 - (-2 * part + 2) ** 2 / 2;
    window.scrollTo(0, from + (top - from) * eased);
    if (part < 1) requestAnimationFrame(move);
  };
  requestAnimationFrame(move);
}

function ProductPage() {
  useEffect(() => linkDevScript(), []);
  useEffect(() => linkServerEdits(), []);
  const { text, reading } = useSyncExternalStore(
    commandLine.subscribe,
    commandLine.get,
    commandLine.get,
  );
  const header = useRef<HTMLElement>(null);
  const windowPlace = useRef<HTMLDivElement>(null);

  // The project is under concurrently before the scroll shows the window, so nothing shows a replacement.
  const showMe = () => {
    pageTour.start();
    // On a narrow page the window's parts lie one under the other, and the tour starts at the shop
    if (matchMedia("(max-width: 640px)").matches) {
      windowPlace.current?.querySelector(".preview")?.scrollIntoView({
        block: "start",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
      return;
    }
    const place = windowPlace.current?.getBoundingClientRect();
    const headerHeight = header.current?.getBoundingClientRect().height ?? 0;
    if (place) scrollPageTo(window.scrollY + place.top - headerHeight - windowGap);
  };

  return (
    <div className="page">
      <header className="top" ref={header}>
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
          <button type="button" className="show-me" onClick={showMe}>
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
      <div className="editor-window-place" ref={windowPlace}>
        <EditorWindow />
      </div>
      <ExplainedCommand />
    </div>
  );
}

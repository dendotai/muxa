import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

export const Route = createFileRoute("/")({ component: ProductPage });

const docsUrl = `${import.meta.env.BASE_URL}docs`;

const flag = (text: string) => <span className="flag">{text}</span>;

// Each part of the muxa command, as the command line shows it, with what it does.
const commandParts: { id: string; text: ReactNode; does: ReactNode }[] = [
  {
    id: "muxa",
    text: "muxa",
    does: "Runs each command that follows as its own process, side by side in one terminal. Each process has a tab and a log file.",
  },
  {
    id: "api",
    text: <>{flag("-s")} api dev</>,
    does: (
      <>
        Runs the script <code>dev</code> of the package <code>api</code>, with the package manager
        of the workspace. Its tab name is <code>api:dev</code>.
      </>
    ),
  },
  {
    id: "web",
    text: <>{flag("-s")} web dev</>,
    does: (
      <>
        Runs the script <code>dev</code> of the package <code>web</code>. Its tab name is{" "}
        <code>web:dev</code>.
      </>
    ),
  },
  {
    id: "db",
    text: (
      <>
        {flag("-c")} <span className="string">"docker compose up postgres"</span> db
      </>
    ),
    does: (
      <>
        Runs any command. The word after the command, <code>db</code>, is its tab name.
      </>
    ),
  },
];

function ProductPage() {
  return (
    <div className="page">
      <header className="top">
        <span className="name">muxa</span>
        <nav className="top-links">
          <a href={docsUrl}>Docs</a>
          <a href="https://github.com/dendotai/muxa">GitHub</a>
        </nav>
      </header>
      <h1>Run your entire dev stack with one concise command.</h1>
      <div className="editor-window" />
      <section className="explained">
        <p className="command">
          <span className="prompt">$ </span>
          {commandParts.map(({ id, text }, index) => (
            <span key={id}>
              {index > 0 && " "}
              <span className="part" data-part={id}>
                {text}
              </span>
            </span>
          ))}
        </p>
        <ul className="parts">
          {commandParts.map(({ id, text, does }) => (
            <li key={id} className="part-does" data-part={id}>
              <span className="part-text">{text}</span>
              <span>{does}</span>
            </li>
          ))}
        </ul>
      </section>
      <footer className="install">
        <span className="install-command">
          <span className="prompt">$ </span>bun add -g @den-ai/muxa
        </span>
        <a className="docs-link" href={docsUrl}>
          Read the docs
        </a>
      </footer>
    </div>
  );
}

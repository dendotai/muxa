import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({ component: ProductPage });

const docsUrl = `${import.meta.env.BASE_URL}docs`;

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
      <p className="command">
        <span className="prompt">$ </span>muxa <span className="flag">-s</span> api dev{" "}
        <span className="flag">-s</span> web dev <span className="flag">-c</span>{" "}
        <span className="string">"docker compose up postgres"</span> db
      </p>
      <div className="editor-window" />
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

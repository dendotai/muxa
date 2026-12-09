import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { EditorWindow } from "@/components/editor-window";
import { ExplainedCommand } from "@/components/explained-command";
import { linkAutoSave } from "@/sample-project/auto-save";
import { linkDevScript } from "@/sample-project/dev-script-link";
import { linkServerEdits } from "@/sample-project/server-edits-link";

export const Route = createFileRoute("/")({ component: ProductPage });

const docsUrl = `${import.meta.env.BASE_URL}docs`;

function ProductPage() {
  useEffect(() => linkDevScript(), []);
  useEffect(() => linkServerEdits(), []);
  useEffect(() => linkAutoSave(), []);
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
      <EditorWindow />
      <ExplainedCommand />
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

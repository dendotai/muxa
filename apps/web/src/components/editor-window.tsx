import type { CSSProperties } from "react";
import { sampleProject } from "@/simulated-screen";
import { Icon, type IconName } from "./editor-window-icons";
import { SimulatedScreen } from "./simulated-screen";

const openFilePath = "package.json";
const openFileText: string = sampleProject.rootPackageJson;

type TreeRow = { path: string; name: string; depth: number; kind: "dir" | "file" };

// Each directory once, above its files, in the order of the file paths.
const treeRows = sampleProject.filePaths.reduce<{ rows: TreeRow[]; dirs: Set<string> }>(
  ({ rows, dirs }, filePath) => {
    const names = filePath.split("/");
    names.forEach((name, depth) => {
      const path = names.slice(0, depth + 1).join("/");
      if (depth === names.length - 1) rows.push({ path, name, depth, kind: "file" });
      else if (!dirs.has(path)) rows.push({ path, name, depth, kind: "dir" });
      dirs.add(path);
    });
    return { rows, dirs };
  },
  { rows: [], dirs: new Set() },
).rows;

const panelTabs = ["Problems", "Output", "Debug Console", "Terminal", "Ports"];
const activePanelTab = "Terminal";
// The panel header drops these first when it gets narrow.
const lowRankPanelTabs = new Set(["Debug Console", "Ports"]);
const lowRankPanelActions = new Set<IconName>(["add", "chevron-down", "split-horizontal", "trash"]);
const panelActions: IconName[] = [
  "add",
  "chevron-down",
  "split-horizontal",
  "trash",
  "ellipsis",
  "chevron-up",
  "close",
];

type Token = { text: string; kind?: "key" | "string" | "number" | "literal" };

// A string before a colon is a key.
const jsonToken =
  /("(?:[^"\\]|\\.)*")(?=\s*:)|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?)|\b(?:true|false|null)\b/g;

function jsonTokens(line: string): Token[] {
  const tokens: Token[] = [];
  let end = 0;
  for (const match of line.matchAll(jsonToken)) {
    if (match.index > end) tokens.push({ text: line.slice(end, match.index) });
    const kind = match[1] ? "key" : match[2] ? "string" : match[3] ? "number" : "literal";
    tokens.push({ text: match[0], kind });
    end = match.index + match[0].length;
  }
  if (end < line.length) tokens.push({ text: line.slice(end) });
  return tokens;
}

function FileIcon({ name }: { name: string }) {
  const type = name.slice(name.lastIndexOf(".") + 1);
  return (
    <span className="file-icon" data-file-type={type}>
      <Icon name={type === "json" ? "json" : "file"} />
    </span>
  );
}

function EditorTab({ name, isFile }: { name: string; isFile?: boolean }) {
  return (
    <div className="editor-tabs">
      <div className="editor-tab">
        {isFile && <FileIcon name={name} />}
        <span>{name}</span>
        <span className="editor-tab-close">
          <Icon name="close" />
        </span>
      </div>
    </div>
  );
}

export function EditorWindow() {
  return (
    <section className="editor-window" aria-label={`The sample project ${sampleProject.dir}`}>
      <div className="window-bar">
        <span className="window-buttons" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="window-title">{sampleProject.dir}</span>
      </div>
      <div className="window-body">
        <div className="side-bar">
          <div className="side-bar-title">
            <span className="side-bar-title-label">Explorer</span>
            <Icon name="ellipsis" className="action" />
          </div>
          <div className="side-bar-section">
            <Icon name="chevron-down" />
            <span>{sampleProject.dir}</span>
          </div>
          <ul className="file-tree" aria-label="Files">
            {treeRows.map(({ path, name, depth, kind }) => (
              <li
                key={path}
                className="tree-row"
                data-open={path === openFilePath || undefined}
                aria-current={path === openFilePath || undefined}
                style={{ "--depth": depth } as CSSProperties}
              >
                <span className="tree-indent" aria-hidden="true" />
                <span className="tree-twistie">
                  {kind === "dir" && <Icon name="chevron-down" />}
                </span>
                {kind === "file" && <FileIcon name={name} />}
                <span className="tree-label">{name}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="window-main">
          <div className="window-panes">
            <div className="open-file">
              <EditorTab name={openFilePath} isFile />
              <div className="breadcrumbs" aria-hidden="true">
                <FileIcon name={openFilePath} />
                <span>{openFilePath}</span>
              </div>
              <ol className="file-text">
                {openFileText.split("\n").map((line, lineIndex) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a file's lines have no identity but their place
                  <li key={lineIndex}>
                    <span>
                      {jsonTokens(line).map(({ text, kind }, tokenIndex) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a line's tokens have no identity but their place
                        <span key={tokenIndex} data-token={kind}>
                          {text}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="preview">
              <EditorTab name="Preview" />
              <div className="preview-bar">
                <span className="preview-url">localhost:5173</span>
              </div>
              <div className="preview-page" />
            </div>
          </div>
          <div className="panel-header">
            <div className="panel-tabs">
              {panelTabs.map((tab) => (
                <span
                  key={tab}
                  className="panel-tab"
                  data-active={tab === activePanelTab || undefined}
                  data-rank={lowRankPanelTabs.has(tab) ? 2 : undefined}
                  aria-hidden={tab !== activePanelTab || undefined}
                >
                  {tab}
                </span>
              ))}
            </div>
            <div className="panel-actions" aria-hidden="true">
              <span className="terminal-name">
                <Icon name="terminal" />
                muxa
              </span>
              {panelActions.map((name) => (
                <span key={name} data-rank={lowRankPanelActions.has(name) ? 2 : undefined}>
                  <Icon name={name} className="action" />
                </span>
              ))}
            </div>
          </div>
          <SimulatedScreen />
        </div>
      </div>
    </section>
  );
}

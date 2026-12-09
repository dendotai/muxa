import { type CSSProperties, type KeyboardEvent, useRef, useState } from "react";
import { sampleFiles } from "@/sample-project/files";
import { highlight } from "@/sample-project/highlight";
import { sampleProject } from "@/simulated-screen";
import { Icon, type IconName } from "./editor-window-icons";
import { SimulatedScreen } from "./simulated-screen";

const firstOpenPath = "package.json";

type TreeRow = { path: string; name: string; depth: number; kind: "dir" | "file" };

// Each directory once, above its files, in the order of the file paths.
const treeRows = sampleFiles.reduce<{ rows: TreeRow[]; dirs: Set<string> }>(
  ({ rows, dirs }, file) => {
    const names = file.path.split("/");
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

const parentPath = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0));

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

function FileIcon({ name }: { name: string }) {
  const type = name.slice(name.lastIndexOf(".") + 1);
  return (
    <span className="file-icon" data-file-type={type}>
      <Icon name={type === "json" ? "json" : "file"} />
    </span>
  );
}

type Pane = "file" | "preview";

export function EditorWindow() {
  const [openPath, setOpenPath] = useState<string | undefined>(firstOpenPath);
  const [collapsedDirs, setCollapsedDirs] = useState<ReadonlySet<string>>(new Set());
  // The one row of the tree that Tab reaches; the arrow keys move it.
  const [focusPath, setFocusPath] = useState(firstOpenPath);
  const [activePane, setActivePane] = useState<Pane>("file");
  const rowElements = useRef(new Map<string, HTMLDivElement>());

  const openFile = sampleFiles.find(({ path }) => path === openPath);
  const openFileName = openFile?.path.slice(openFile.path.lastIndexOf("/") + 1);
  const lines = openFile ? highlight(openFile.path, openFile.text) : [];
  const shownRows = treeRows.filter(
    ({ path }) => ![...collapsedDirs].some((dir) => path.startsWith(`${dir}/`)),
  );

  const focusRow = (path: string | undefined) => {
    if (path === undefined) return;
    setFocusPath(path);
    rowElements.current.get(path)?.focus();
  };

  const setCollapsed = (path: string, collapsed: boolean) => {
    const dirs = new Set(collapsedDirs);
    if (collapsed) dirs.add(path);
    else dirs.delete(path);
    setCollapsedDirs(dirs);
  };

  const activate = ({ path, kind }: TreeRow) => {
    setFocusPath(path);
    if (kind === "dir") {
      setCollapsed(path, !collapsedDirs.has(path));
      return;
    }
    setOpenPath(path);
    setActivePane("file");
  };

  const onRowKeyDown = (event: KeyboardEvent, row: TreeRow) => {
    const index = shownRows.indexOf(row);
    const isOpenDir = row.kind === "dir" && !collapsedDirs.has(row.path);
    switch (event.key) {
      case "ArrowDown":
        focusRow(shownRows[index + 1]?.path);
        break;
      case "ArrowUp":
        focusRow(shownRows[index - 1]?.path);
        break;
      case "Home":
        focusRow(shownRows[0]?.path);
        break;
      case "End":
        focusRow(shownRows.at(-1)?.path);
        break;
      case "ArrowRight":
        if (isOpenDir) focusRow(shownRows[index + 1]?.path);
        else if (row.kind === "dir") setCollapsed(row.path, false);
        break;
      case "ArrowLeft":
        if (isOpenDir) setCollapsed(row.path, true);
        else if (row.depth > 0) focusRow(parentPath(row.path));
        break;
      case "Enter":
      case " ":
        activate(row);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const closeFile = () => {
    setOpenPath(undefined);
    // The close mark leaves the page with its tab, so the focus goes to the tree.
    rowElements.current.get(focusPath)?.focus();
  };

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
          <div className="file-tree" role="tree" aria-label="Files">
            {shownRows.map((row) => {
              const { path, name, depth, kind } = row;
              return (
                <div
                  key={path}
                  ref={(element) => {
                    if (element) rowElements.current.set(path, element);
                    else rowElements.current.delete(path);
                  }}
                  className="tree-row"
                  role="treeitem"
                  aria-level={depth + 1}
                  aria-expanded={kind === "dir" ? !collapsedDirs.has(path) : undefined}
                  aria-selected={kind === "file" ? path === openPath : undefined}
                  tabIndex={path === focusPath ? 0 : -1}
                  style={{ "--depth": depth } as CSSProperties}
                  onClick={() => activate(row)}
                  onKeyDown={(event) => onRowKeyDown(event, row)}
                >
                  <span className="tree-indent" aria-hidden="true" />
                  <span className="tree-twistie">
                    {kind === "dir" && (
                      <Icon
                        name="chevron-down"
                        className={collapsedDirs.has(path) ? "collapsed-dir-twistie" : undefined}
                      />
                    )}
                  </span>
                  {kind === "file" && <FileIcon name={name} />}
                  <span className="tree-label">{name}</span>
                </div>
              );
            })}
          </div>
        </div>
        <div className="window-main">
          <div className="window-panes">
            <div className="open-file">
              <div className="editor-tabs">
                {openFile && openFileName && (
                  <div className="editor-tab" data-active={activePane === "file" || undefined}>
                    <button
                      type="button"
                      className="editor-tab-name"
                      aria-pressed={activePane === "file"}
                      onClick={() => setActivePane("file")}
                    >
                      <FileIcon name={openFileName} />
                      <span>{openFileName}</span>
                    </button>
                    <button
                      type="button"
                      className="editor-tab-close"
                      aria-label={`Close ${openFile.path}`}
                      onClick={closeFile}
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                )}
              </div>
              <div className="breadcrumbs" aria-hidden="true">
                {openFile?.path.split("/").map((name, depth, names) =>
                  depth < names.length - 1 ? (
                    <span key={names.slice(0, depth + 1).join("/")} className="breadcrumb-dir">
                      {name}
                    </span>
                  ) : (
                    <span key={openFile.path} className="breadcrumb-file">
                      <FileIcon name={name} />
                      {name}
                    </span>
                  ),
                )}
              </div>
              <ol
                // A newly opened file starts at its first line.
                key={openPath}
                className="file-text"
                style={
                  {
                    "--line-number-width": `${Math.max(2, String(lines.length).length)}ch`,
                  } as CSSProperties
                }
              >
                {lines.map((tokens, lineIndex) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a file's lines have no identity but their place
                  <li key={lineIndex}>
                    <span>
                      {tokens.map(({ text, kind }, tokenIndex) => (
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
              <div className="editor-tabs">
                <div className="editor-tab" data-active={activePane === "preview" || undefined}>
                  <button
                    type="button"
                    className="editor-tab-name"
                    aria-pressed={activePane === "preview"}
                    onClick={() => setActivePane("preview")}
                  >
                    Preview
                  </button>
                </div>
              </div>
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

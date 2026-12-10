import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { offsetAt } from "@/sample-project/code-frame";
import { useSampleProjectEdits } from "@/sample-project/edits";
import { fileKind } from "@/sample-project/file-kind";
import { sampleFiles } from "@/sample-project/files";
import { highlight, loadHighlighter } from "@/sample-project/highlight";
import { sampleProject } from "@/simulated-screen";
import { FileTypeIcon, hasFileGlyph, Icon } from "./editor-window-icons";
import { PreviewBar, PreviewPage } from "./preview";
import { SimulatedScreen } from "./simulated-screen";
import { type Caret, StatusBar } from "./status-bar";
import { useEditorWindowSizes } from "./use-editor-window-sizes";

const firstOpenPath = "package.json";
// Collapsed at first, so the tree with the shop's files fits the side bar at the window's first height.
const firstCollapsedDirs: ReadonlySet<string> = new Set(["api"]);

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

function FileIcon({ name }: { name: string }) {
  const kind = fileKind(name);
  return (
    <span className="file-icon" data-file-type={kind}>
      {hasFileGlyph(kind) ? <FileTypeIcon type={kind} /> : <Icon name="file" />}
    </span>
  );
}

/** Puts text in place of the selection as typing does, so the browser's undo takes it back. */
function insertText(area: HTMLTextAreaElement, text: string) {
  if (document.execCommand("insertText", false, text)) return;
  area.setRangeText(text, area.selectionStart, area.selectionEnd, "end");
  area.dispatchEvent(new Event("input", { bubbles: true }));
}

const modifierKeys = new Set(["Shift", "Control", "Alt", "Meta"]);

export function EditorWindow() {
  const [openPath, setOpenPath] = useState<string | undefined>(firstOpenPath);
  const [collapsedDirs, setCollapsedDirs] = useState(firstCollapsedDirs);
  // The one row of the tree that Tab reaches; the arrow keys move it.
  const [focusPath, setFocusPath] = useState(firstOpenPath);
  const rowElements = useRef(new Map<string, HTMLDivElement>());
  const fileTree = useRef<HTMLDivElement>(null);
  const edits = useSampleProjectEdits();
  const [highlighterLoaded, setHighlighterLoaded] = useState(false);
  // Set by Escape: the next Tab moves the focus, as it does outside the editor.
  const tabLeavesEditor = useRef(false);
  const editorHintId = useId();
  const sizes = useEditorWindowSizes();
  const fileInput = useRef<HTMLTextAreaElement>(null);
  const fileLines = useRef<HTMLOListElement>(null);
  // The place the caret goes to once its file is drawn; a new object for each request.
  const [caretPlace, setCaretPlace] = useState<{ line: number; column?: number }>();
  const windowElement = useRef<HTMLElement>(null);
  // The window as the whole screen, by the browser's full screen.
  const [fullScreen, setFullScreen] = useState(false);
  // The window over the whole page, where the browser gives no full screen (Safari on an iPhone, an embedded browser).
  const [fillsPage, setFillsPage] = useState(false);
  const large = fullScreen || fillsPage;

  useEffect(() => {
    const follow = () => {
      const full = document.fullscreenElement === windowElement.current;
      setFullScreen(full);
      if (full) setFillsPage(false);
    };
    document.addEventListener("fullscreenchange", follow);
    return () => document.removeEventListener("fullscreenchange", follow);
  }, []);

  // The page under the window does not scroll.
  useEffect(() => {
    document.body.classList.toggle("editor-window-fills-page", fillsPage);
    return () => document.body.classList.remove("editor-window-fills-page");
  }, [fillsPage]);

  const toggleFullScreen = () => {
    const element = windowElement.current;
    if (fullScreen) void document.exitFullscreen();
    else if (fillsPage) setFillsPage(false);
    else {
      // A browser that refuses rejects the request; an embedded one may never answer it.
      const fill = () => setFillsPage(document.fullscreenElement !== element);
      element?.requestFullscreen?.().catch(fill);
      setTimeout(fill, 300);
    }
  };
  // The caret of the file it was read in; another file starts at its first character.
  const [caretOf, setCaretOf] = useState<Caret & { path?: string }>({ at: 0, anchor: 0 });
  const caret: Caret = caretOf.path === openPath ? caretOf : { at: 0, anchor: 0 };

  const readCaret = () => {
    const area = fileInput.current;
    if (!area) return;
    const { selectionStart: start, selectionEnd: end } = area;
    const backward = area.selectionDirection === "backward";
    const next = { path: openPath, at: backward ? start : end, anchor: backward ? end : start };
    if (next.path !== caretOf.path || next.at !== caretOf.at || next.anchor !== caretOf.anchor) {
      setCaretOf(next);
    }
  };

  useEffect(() => {
    const area = fileInput.current;
    if (!caretPlace || !area) return;
    const offset = offsetAt(area.value, caretPlace.line, caretPlace.column);
    area.focus({ preventScroll: true });
    area.setSelectionRange(offset, offset);
    const line = fileLines.current?.children[caretPlace.line - 1];
    const scroller = area.closest(".file-text");
    if (line instanceof HTMLElement && scroller) {
      scroller.scrollTop = line.offsetTop - (scroller.clientHeight - line.offsetHeight) / 2;
    }
  }, [caretPlace]);

  const openFileAt = (path: string, line?: number, column?: number) => {
    setOpenPath(path);
    setFocusPath(path);
    setCollapsedDirs(new Set([...collapsedDirs].filter((dir) => !path.startsWith(`${dir}/`))));
    if (line !== undefined) setCaretPlace({ line, column });
  };

  // A tree lower than its rows shows the row of the open file, and scrolls nothing else.
  useEffect(() => {
    const tree = fileTree.current;
    const row = openPath === undefined ? undefined : rowElements.current.get(openPath);
    if (!tree || !row) return;
    const { top, bottom } = tree.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    if (rowBox.top < top) tree.scrollTop -= top - rowBox.top;
    else if (rowBox.bottom > bottom) tree.scrollTop += rowBox.bottom - bottom;
  }, [openPath]);

  const openFile = sampleFiles.find(({ path }) => path === openPath);
  const openFileName = openFile?.path.slice(openFile.path.lastIndexOf("/") + 1);
  const openText = openFile ? (edits.text(openFile.path) ?? openFile.text) : undefined;
  const openFileUnsaved = openFile ? edits.isUnsaved(openFile.path) : false;
  // The browser tells of no caret that a new text or a script moved
  // biome-ignore lint/correctness/useExhaustiveDependencies: the caret is read again after each of these changed
  useEffect(readCaret, [openPath, openText, caretPlace]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the loaded highlighter gives the same text other tokens
  const lines = useMemo(
    () => (openFile && openText !== undefined ? highlight(openFile.path, openText) : []),
    [openFile, openText, highlighterLoaded],
  );
  const shownRows = treeRows.filter(
    ({ path }) => ![...collapsedDirs].some((dir) => path.startsWith(`${dir}/`)),
  );

  // As a desktop editor's tree has it: the guide of an expanded directory is the active one while
  // the focused row or the open file is that directory or lies right in it.
  const activeGuideDirs = new Set(
    [focusPath, openPath].flatMap((path) => {
      if (path === undefined) return [];
      const isOpenDir =
        treeRows.some((row) => row.path === path && row.kind === "dir") && !collapsedDirs.has(path);
      return isOpenDir ? [path] : [parentPath(path)].filter(Boolean);
    }),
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

  const onEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (modifierKeys.has(event.key)) return;
    const tabLeaves = tabLeavesEditor.current;
    tabLeavesEditor.current = event.key === "Escape";
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const area = event.currentTarget;
    if (event.key === "Tab" && !event.shiftKey && !tabLeaves) {
      event.preventDefault();
      insertText(area, "  ");
    } else if (event.key === "Enter") {
      const lineStart = area.value.lastIndexOf("\n", area.selectionStart - 1) + 1;
      const indent = /^[ \t]*/.exec(area.value.slice(lineStart, area.selectionStart))?.[0];
      event.preventDefault();
      insertText(area, `\n${indent ?? ""}`);
    }
  };

  const onEditorFocus = () => {
    // With no highlighter, an edited text stays in the plain text colour.
    loadHighlighter().then(
      () => setHighlighterLoaded(true),
      () => {},
    );
  };

  // The save of a desktop editor, for the open file, wherever the focus is in the window. The
  // browser's own dialog for saving a page never opens here, with or without an unsaved text.
  const onWindowKeyDown = (event: KeyboardEvent) => {
    if (event.key.toLowerCase() !== "s" || !(event.metaKey || event.ctrlKey)) return;
    if (event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (openPath !== undefined) edits.save(openPath);
  };

  const closeFile = () => {
    setOpenPath(undefined);
    // The close mark leaves the page with its tab, so the focus goes to the tree.
    rowElements.current.get(focusPath)?.focus();
  };

  return (
    <>
      <div className="editor-window-column" ref={sizes.columnElement}>
        <div className="editor-window-frame" {...sizes.windowProps}>
          <section
            ref={windowElement}
            className="editor-window"
            data-fills-page={fillsPage ? true : undefined}
            aria-label={`The sample project ${sampleProject.dir}`}
            onKeyDown={onWindowKeyDown}
          >
            <div className="window-bar">
              <span className="window-buttons" aria-hidden="true">
                <span>
                  <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
                    <path d="M4.5 4.5l5 5M9.5 4.5l-5 5" />
                  </svg>
                </span>
                <span>
                  <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
                    <path d="M3.75 7h6.5" />
                  </svg>
                </span>
                <span>
                  <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
                    <path
                      className="filled"
                      d={
                        large
                          ? "M6.6 6.6H2.8L6.6 2.8zM7.4 7.4h3.8L7.4 11.2z"
                          : "M4 4h4.2L4 8.2zM10 10H5.8L10 5.8z"
                      }
                    />
                  </svg>
                </span>
              </span>
              <button
                type="button"
                className="window-full-screen"
                aria-label={large ? "Leave full screen" : "Full screen"}
                aria-pressed={large}
                onClick={toggleFullScreen}
              />
              <span className="window-title">{sampleProject.dir}</span>
            </div>
            <div className="window-body">
              <div className="side-bar">
                <div className="side-bar-title">
                  <span className="side-bar-title-label">Explorer</span>
                </div>
                <div className="side-bar-section">
                  <Icon name="chevron-down" />
                  <span>{sampleProject.dir}</span>
                </div>
                <div className="file-tree" ref={fileTree} role="tree" aria-label="Files">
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
                        <span className="tree-indent" aria-hidden="true">
                          {path
                            .split("/")
                            .slice(0, depth)
                            .map((_, level, names) => {
                              const dir = names.slice(0, level + 1).join("/");
                              return (
                                <span
                                  key={dir}
                                  className="indent-guide"
                                  data-active={activeGuideDirs.has(dir) || undefined}
                                />
                              );
                            })}
                        </span>
                        <span className="tree-twistie">
                          {kind === "dir" && (
                            <Icon
                              name="chevron-down"
                              className={
                                collapsedDirs.has(path) ? "collapsed-dir-twistie" : undefined
                              }
                            />
                          )}
                        </span>
                        {kind === "file" ? (
                          <FileIcon name={name} />
                        ) : (
                          <span className="folder-icon">
                            <Icon name={collapsedDirs.has(path) ? "folder" : "folder-opened"} />
                          </span>
                        )}
                        <span className="tree-label">{name}</span>
                        {kind === "file" && edits.isUnsaved(path) && (
                          <>
                            <span className="visually-hidden">, unsaved</span>
                            <span className="unsaved-dot" aria-hidden="true" />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div
                className="pane-divider"
                data-divider="side-bar"
                {...sizes.handle("side-bar", "Side bar width")}
              />
              <div className="window-main">
                <div className="window-panes">
                  <div className="open-file">
                    <div className="editor-tabs">
                      {openFile && openFileName && (
                        <div className="editor-tab" data-unsaved={openFileUnsaved || undefined}>
                          <span className="editor-tab-name">
                            <FileIcon name={openFileName} />
                            <span>{openFileName}</span>
                            {openFileUnsaved && <span className="visually-hidden">, unsaved</span>}
                          </span>
                          <button
                            type="button"
                            className="editor-tab-close"
                            aria-label={`Close ${openFile.path}`}
                            onClick={closeFile}
                          >
                            <Icon name="close" className="close-mark" />
                            {openFileUnsaved && <span className="unsaved-dot" aria-hidden="true" />}
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="breadcrumbs" aria-hidden="true">
                      {openFile?.path.split("/").map((name, depth, names) =>
                        depth < names.length - 1 ? (
                          <span
                            key={names.slice(0, depth + 1).join("/")}
                            className="breadcrumb-dir"
                          >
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
                    <div
                      // A newly opened file starts at its first line.
                      key={openPath}
                      className="file-text"
                      style={
                        {
                          "--line-number-width": `${Math.max(2, String(lines.length).length)}ch`,
                        } as CSSProperties
                      }
                    >
                      {openFile && openText !== undefined && (
                        <div className="file-layers">
                          <textarea
                            ref={fileInput}
                            className="file-input"
                            aria-label={`Text of ${openFile.path}`}
                            aria-describedby={editorHintId}
                            spellCheck={false}
                            autoCapitalize="off"
                            autoComplete="off"
                            autoCorrect="off"
                            value={openText}
                            onChange={(event) => edits.setText(openFile.path, event.target.value)}
                            onKeyDown={onEditorKeyDown}
                            onSelect={readCaret}
                            onFocus={onEditorFocus}
                            onBlur={() => {
                              tabLeavesEditor.current = false;
                            }}
                          />
                          <ol className="file-lines" ref={fileLines} aria-hidden="true">
                            {lines.map((tokens, lineIndex) => (
                              // biome-ignore lint/suspicious/noArrayIndexKey: a file's lines have no identity but their place
                              <li key={lineIndex}>
                                <span>
                                  {tokens.map(({ text, color }, tokenIndex) => (
                                    // biome-ignore lint/suspicious/noArrayIndexKey: a line's tokens have no identity but their place
                                    <span key={tokenIndex} style={color ? { color } : undefined}>
                                      {text}
                                    </span>
                                  ))}
                                </span>
                              </li>
                            ))}
                          </ol>
                          <span id={editorHintId} className="visually-hidden">
                            Tab inserts two spaces. Escape, then Tab, moves to the next control.
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div
                    className="pane-divider"
                    data-divider="split"
                    {...sizes.handle("split", "Editor and preview split")}
                  />
                  <div className="preview">
                    <PreviewBar />
                    <PreviewPage onOpenFile={openFileAt} />
                  </div>
                </div>
                <div
                  className="pane-divider"
                  data-divider="panel"
                  {...sizes.handle("panel", "Panel height")}
                />
                <div className="panel-header">
                  <div className="panel-tabs">
                    <span className="panel-tab" data-active>
                      Terminal
                    </span>
                  </div>
                </div>
                <SimulatedScreen />
              </div>
            </div>
            <StatusBar
              openFile={
                openFile && openText !== undefined
                  ? { path: openFile.path, text: openText, unsaved: openFileUnsaved }
                  : undefined
              }
              caret={caret}
              onOpenFile={openFileAt}
              onSave={edits.save}
              onFocusScreen={() =>
                windowElement.current?.querySelector<HTMLElement>(".muxa-screen")?.focus()
              }
            />
          </section>
          <div
            className="window-edge"
            data-edge="left"
            {...sizes.handle("left", "Window width, left edge")}
          />
          <div
            className="window-edge"
            data-edge="right"
            {...sizes.handle("right", "Window width, right edge")}
          />
          <div
            className="window-edge"
            data-edge="bottom"
            {...sizes.handle("bottom", "Window height")}
          />
          <div
            className="window-edge"
            data-edge="bottom-left"
            aria-hidden="true"
            {...sizes.corner("bottom-left")}
          />
          <div
            className="window-edge"
            data-edge="bottom-right"
            aria-hidden="true"
            {...sizes.corner("bottom-right")}
          />
        </div>
      </div>
      <p className="editor-window-hint">
        A simulation. Edit a file and save it with ⌘S or Ctrl+S. Open a product, and web and api
        print each request. Select db, stop it with x, press + on a product, then read api.
      </p>
    </>
  );
}

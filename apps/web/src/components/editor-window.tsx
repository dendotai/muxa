import { sampleProject } from "@/simulated-screen";
import { SimulatedScreen } from "./simulated-screen";

const openFilePath = "package.json";

type TreeRow = { name: string; depth: number; path?: string };

// Each directory once, above its files, in the order of the file paths.
const treeRows = sampleProject.filePaths.reduce<{ rows: TreeRow[]; dirs: Set<string> }>(
  ({ rows, dirs }, path) => {
    const names = path.split("/");
    names.forEach((name, depth) => {
      const dir = names.slice(0, depth + 1).join("/");
      if (depth === names.length - 1) rows.push({ name, depth, path });
      else if (!dirs.has(dir)) rows.push({ name, depth });
      dirs.add(dir);
    });
    return { rows, dirs };
  },
  { rows: [], dirs: new Set() },
).rows;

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
        <div className="file-tree">
          <div className="panel-heading">EXPLORER</div>
          <ul>
            {treeRows.map(({ name, depth, path }) => (
              <li
                key={path ?? `${depth} ${name}`}
                className={path ? "file" : "dir"}
                data-open={path === openFilePath || undefined}
                style={{ paddingLeft: `${1 + depth * 2}ch` }}
              >
                {name}
              </li>
            ))}
          </ul>
        </div>
        <div className="window-main">
          <div className="window-panes">
            <div className="open-file">
              <div className="pane-bar">
                <span className="open-file-name">{openFilePath}</span>
                <span className="open-file-dir">{sampleProject.dir}</span>
              </div>
              <ol className="file-text">
                {sampleProject.rootPackageJson.split("\n").map((line, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a file's lines have no identity but their place
                  <li key={index}>{line}</li>
                ))}
              </ol>
            </div>
            <div className="preview">
              <div className="pane-bar">
                <span className="preview-url">localhost:5173</span>
              </div>
              <div className="preview-page" />
            </div>
          </div>
          <div className="panel-heading terminal-heading">TERMINAL</div>
          <SimulatedScreen />
        </div>
      </div>
    </section>
  );
}

import { type KeyboardEvent, type MouseEvent, useReducer, useRef } from "react";
import {
  act,
  frame,
  initialScreen,
  keyAction,
  processListTitle,
  type Row,
  type Span,
  sampleProject,
} from "@/simulated-screen";

/**
 * The spans of a row, grouped by ground. A cell is a fraction of a pixel wide, so a ground painted
 * span by span shows a seam between two spans of one ground.
 */
function groundRuns(row: Row): { ground?: string; spans: Span[] }[] {
  const runs: { ground?: string; spans: Span[] }[] = [];
  for (const span of row) {
    const last = runs.at(-1);
    if (last && last.ground === span.ground) last.spans.push(span);
    else runs.push({ ground: span.ground, spans: [span] });
  }
  return runs;
}

const title = processListTitle(sampleProject.dir, sampleProject.rootPackageJson);

export function SimulatedScreen() {
  const [state, dispatch] = useReducer(act, initialScreen);
  const grid = useRef<HTMLDivElement>(null);
  const shown = frame(state, title);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const action = keyAction(event.key);
    if (!action) return;
    event.preventDefault();
    dispatch(action);
  };

  const onClick = (event: MouseEvent) => {
    if (!grid.current) return;
    const { left, top, width, height } = grid.current.getBoundingClientRect();
    const column = Math.floor((event.clientX - left) / (width / shown.columns));
    const row = Math.floor((event.clientY - top) / (height / shown.rows.length));
    const click = shown.clicks.find(
      (candidate) => candidate.row === row && candidate.from <= column && column < candidate.to,
    );
    if (click) dispatch(click.action);
  };

  return (
    <div
      className="muxa-screen"
      role="application"
      aria-label="The muxa screen, simulated"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the screen takes keys as the real muxa does, so it must take focus
      tabIndex={0}
      style={{ background: shown.ground }}
      onKeyDown={onKeyDown}
      onClick={onClick}
      onFocus={() => dispatch({ type: "focus" })}
      onBlur={() => dispatch({ type: "blur" })}
    >
      <div className="screen-grid" ref={grid}>
        {shown.rows.map((row, rowIndex) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the grid has a fixed count of rows
          <div key={rowIndex} className="screen-row">
            {groundRuns(row).map((run, runIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a row's runs have no identity but their place
              <span key={runIndex} style={{ background: run.ground }}>
                {run.spans.map((span, index) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: a run's spans have no identity but their place
                    key={index}
                    style={{ color: span.color, fontWeight: span.bold ? 700 : undefined }}
                  >
                    {span.text}
                  </span>
                ))}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

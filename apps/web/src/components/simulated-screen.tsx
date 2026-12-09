import {
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useEffectEvent,
  useRef,
  useSyncExternalStore,
} from "react";
import { commandLine } from "@/command-line";
import {
  act,
  frame,
  keyAction,
  type Row,
  rowSlice,
  type Span,
  simulatedScreen,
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

/** The cells of a row, each ground painted once. */
function Cells({ row }: { row: Row }) {
  return groundRuns(row).map((run, runIndex) => (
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
  ));
}

// One notch of a mouse wheel is 100 pixels in most browsers, and scrolls the real muxa 5 rows
const wheelPixelsPerRow = 20;

// A cell is a fraction of a pixel wide, so its width is read from a run of them
const measuredCellCount = 100;

export function SimulatedScreen() {
  const state = useSyncExternalStore(
    simulatedScreen.subscribe,
    simulatedScreen.get,
    simulatedScreen.get,
  );
  const { dispatch } = simulatedScreen;
  const screen = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  /** The wheel's pixels not yet turned into rows */
  const wheelRest = useRef(0);
  /** Where the finger that drags over the output was at the last row it scrolled */
  const dragY = useRef<number>(undefined);
  const cellMeasure = useRef<HTMLSpanElement>(null);
  const shown = frame(state);

  // The process list follows the command line
  const { processes } = useSyncExternalStore(
    commandLine.subscribe,
    commandLine.get,
    commandLine.get,
  ).started;
  useEffect(() => dispatch({ type: "run", processes }), [processes]);

  // The grid fills the panel, as a program redraws to the size of its terminal
  useEffect(() => {
    const element = screen.current;
    if (!element) return;
    const fill = () => {
      const cellWidth =
        (cellMeasure.current?.getBoundingClientRect().width ?? 0) / measuredCellCount;
      const rowHeight = grid.current?.firstElementChild?.getBoundingClientRect().height ?? 0;
      if (cellWidth === 0 || rowHeight === 0) return;
      dispatch({
        type: "resize",
        columns: Math.floor(element.clientWidth / cellWidth),
        rows: Math.floor(element.clientHeight / rowHeight),
      });
    };
    // An observer first reports with the next frame, and a page in a background tab draws none
    fill();
    const observer = new ResizeObserver(fill);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const cellAt = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    if (!grid.current) return undefined;
    const { left, top, width, height } = grid.current.getBoundingClientRect();
    return {
      column: Math.floor((clientX - left) / (width / shown.columns)),
      row: Math.floor((clientY - top) / (height / shown.rows.length)),
    };
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.altKey) return;
    const action = keyAction(state, event.key, event.ctrlKey);
    if (!action) return;
    // A key that changes nothing, as Page Down at the end of the output, stays the browser's
    if (act(state, action) === state) return;
    event.preventDefault();
    dispatch(action);
  };

  const onClick = (event: MouseEvent) => {
    const cell = cellAt(event);
    const click =
      cell &&
      shown.clicks.find(
        ({ row, from, to }) => row === cell.row && from <= cell.column && cell.column < to,
      );
    if (click) dispatch(click.action);
  };

  const overOutput = (point: { clientX: number; clientY: number }) => {
    const cell = cellAt(point);
    const pane = shown.outputPane;
    return (
      cell !== undefined &&
      pane !== undefined &&
      cell.row >= pane.top &&
      cell.row < pane.bottom &&
      cell.column >= pane.left &&
      cell.column < pane.right
    );
  };

  // React listens to the wheel passively, and such a listener cannot keep the page from scrolling
  const onWheel = useEffectEvent((event: WheelEvent) => {
    if (!overOutput(event) || event.ctrlKey || event.deltaY === 0) return;
    const up = event.deltaY < 0;
    // At the end of the output in that direction the wheel scrolls the page
    if (act(state, { type: "scroll", rows: up ? 1 : -1 }) === state) {
      wheelRest.current = 0;
      return;
    }
    event.preventDefault();
    wheelRest.current += event.deltaY;
    const rows = Math.trunc(wheelRest.current / wheelPixelsPerRow);
    if (rows === 0) return;
    wheelRest.current -= rows * wheelPixelsPerRow;
    dispatch({ type: "scroll", rows: -rows });
  });
  // A finger that drags over the output scrolls it as the wheel does, a row for each row it moves
  const onTouchStart = useEffectEvent((event: TouchEvent) => {
    const [touch] = event.touches;
    dragY.current =
      touch && event.touches.length === 1 && overOutput(touch) ? touch.clientY : undefined;
  });
  const onTouchMove = useEffectEvent((event: TouchEvent) => {
    const [touch] = event.touches;
    const rowHeight = grid.current?.firstElementChild?.getBoundingClientRect().height ?? 0;
    if (!touch || dragY.current === undefined || rowHeight === 0) return;
    const moved = touch.clientY - dragY.current;
    // At the end of the output in that direction the drag scrolls the page
    if (act(state, { type: "scroll", rows: moved > 0 ? 1 : -1 }) === state) {
      dragY.current = touch.clientY;
      return;
    }
    if (event.cancelable) event.preventDefault();
    const rows = Math.trunc(moved / rowHeight);
    if (rows === 0) return;
    dragY.current += rows * rowHeight;
    dispatch({ type: "scroll", rows });
  });
  useEffect(() => {
    const element = screen.current;
    element?.addEventListener("wheel", onWheel, { passive: false });
    element?.addEventListener("touchstart", onTouchStart, { passive: true });
    element?.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      element?.removeEventListener("wheel", onWheel);
      element?.removeEventListener("touchstart", onTouchStart);
      element?.removeEventListener("touchmove", onTouchMove);
    };
  }, []);

  return (
    <div
      className="muxa-screen"
      ref={screen}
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
      <span className="screen-cell-measure" aria-hidden="true">
        <span ref={cellMeasure}>{"0".repeat(measuredCellCount)}</span>
      </span>
      <div className="screen-grid" ref={grid}>
        {shown.rows.map((row, rowIndex) => {
          const buttons = shown.buttons
            .filter((button) => button.row === rowIndex)
            .sort((a, b) => a.from - b.from);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a row of the grid has no identity but its place
            <div key={rowIndex} className="screen-row">
              {buttons.map(({ from, to, action, name }, index) => (
                <Fragment key={name}>
                  <Cells row={rowSlice(row, buttons[index - 1]?.to ?? 0, from)} />
                  <button
                    type="button"
                    className="screen-button"
                    aria-label={name}
                    // The screen keeps the keyboard, so the next key is the screen's
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      event.stopPropagation();
                      screen.current?.focus();
                      dispatch(action);
                    }}
                  >
                    <Cells row={rowSlice(row, from, to)} />
                  </button>
                </Fragment>
              ))}
              <Cells row={rowSlice(row, buttons.at(-1)?.to ?? 0, shown.columns)} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

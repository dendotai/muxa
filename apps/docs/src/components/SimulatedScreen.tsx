import {
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  act,
  createSimulatedScreen,
  frame,
  keyAction,
  type Row,
  rowSlice,
  type ScreenAction,
  type Span,
  sampleProject,
  selectedText,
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

// While a drag rests on the top or the bottom row of the output, dekit scrolls a row this often
const restingDragMilliseconds = 50;

const rowHeightOf = (grid: HTMLElement | null) =>
  grid?.firstElementChild?.getBoundingClientRect().height ?? 0;

/** The muxa screen of one fixed command, for the Keys reference: a reader tries each key on the page that lists it. */
export function SimulatedScreen() {
  const [simulatedScreen] = useState(createSimulatedScreen);
  const state = useSyncExternalStore(
    simulatedScreen.subscribe,
    simulatedScreen.get,
    simulatedScreen.get,
  );
  const { dispatch } = simulatedScreen;
  /** What a key or a button of the screen does. The copy of copy mode puts the selected text on the clipboard. */
  const send = (action: ScreenAction) => {
    const text = action.type === "copy-selection" ? selectedText(simulatedScreen.get()) : undefined;
    // A browser that gives the page no clipboard copies nothing, and copy mode ends all the same
    if (text !== undefined) navigator.clipboard?.writeText(text).catch(() => undefined);
    dispatch(action);
  };
  // React sets it before any effect or event reads it
  const screen = useRef<HTMLDivElement>(null as unknown as HTMLDivElement);
  // Null from when the page drops the screen until its effects end, and the observer and the listeners below still run then
  const grid = useRef<HTMLDivElement>(null);
  /** The wheel's pixels not yet turned into rows */
  const wheelRest = useRef(0);
  /** Where the finger that drags over the output was at the last row it scrolled */
  const dragY = useRef<number>(undefined);
  /** The cell under the mouse while its button is down on the output, and whether it has left the cell of the press */
  const held = useRef<{ row: number; column: number; dragged: boolean }>(undefined);
  const restingDrag = useRef<ReturnType<typeof setInterval>>(undefined);
  /** The release of a drag is no click on the cell it ends over */
  const endedDrag = useRef(false);
  const cellMeasure = useRef<HTMLSpanElement>(null);
  const shown = frame(state);

  // The grid fills the panel, as a program redraws to the size of its terminal
  useEffect(() => {
    const element = screen.current;
    const fill = () => {
      const cellWidth =
        (cellMeasure.current?.getBoundingClientRect().width ?? 0) / measuredCellCount;
      const height = rowHeightOf(grid.current);
      // A page that is not on screen has no sizes
      if (cellWidth === 0 || height === 0) return;
      dispatch({
        type: "resize",
        columns: Math.floor(element.clientWidth / cellWidth),
        rows: Math.floor(element.clientHeight / height),
      });
    };
    // An observer first reports with the next frame, and a page in a background tab draws none
    fill();
    const observer = new ResizeObserver(fill);
    observer.observe(element);
    return () => observer.disconnect();
  }, [dispatch]);

  const cellAt = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    const { left, top, width, height } = (grid.current as HTMLDivElement).getBoundingClientRect();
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
    send(action);
  };

  const onClick = (event: MouseEvent) => {
    if (endedDrag.current) return;
    const cell = cellAt(event);
    const click = shown.clicks.find(
      ({ row, from, to }) => row === cell.row && from <= cell.column && cell.column < to,
    );
    if (click) dispatch(click.action);
  };

  const overOutput = (point: { clientX: number; clientY: number }) => {
    if (!grid.current) return false;
    const cell = cellAt(point);
    const pane = shown.outputPane;
    return (
      pane !== undefined &&
      cell.row >= pane.top &&
      cell.row < pane.bottom &&
      cell.column >= pane.left &&
      cell.column < pane.right
    );
  };

  // A drag of the mouse over the output selects its cells, as in the real muxa. A finger scrolls
  // the output instead (below), so only a mouse selects.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    // A button of the screen keeps its click, which a captured pointer would take from it
    if ((event.target as Element).closest(".screen-button")) return;
    const cell = cellAt(event);
    endedDrag.current = false;
    dispatch({ type: "mouse-down", ...cell });
    if (!overOutput(event)) return;
    // The drag goes on while the pointer is outside the screen
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = { ...cell, dragged: false };
    clearInterval(restingDrag.current);
    restingDrag.current = setInterval(() => {
      if (held.current?.dragged) dispatch({ type: "mouse-drag", ...held.current });
    }, restingDragMilliseconds);
  };
  // A terminal reports a drag once for each cell the pointer enters
  const onPointerMove = (event: PointerEvent) => {
    if (!held.current) return;
    const cell = cellAt(event);
    if (cell.row === held.current.row && cell.column === held.current.column) return;
    held.current = { ...cell, dragged: true };
    dispatch({ type: "mouse-drag", ...cell });
  };
  const onPointerUp = () => {
    if (!held.current) return;
    endedDrag.current = held.current.dragged;
    held.current = undefined;
    clearInterval(restingDrag.current);
    dispatch({ type: "mouse-up" });
  };
  useEffect(() => () => clearInterval(restingDrag.current), []);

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
    const touch = event.touches[0] as Touch;
    dragY.current = event.touches.length === 1 && overOutput(touch) ? touch.clientY : undefined;
  });
  const onTouchMove = useEffectEvent((event: TouchEvent) => {
    const touch = event.touches[0] as Touch;
    const height = rowHeightOf(grid.current);
    if (dragY.current === undefined || height === 0) return;
    const moved = touch.clientY - dragY.current;
    // At the end of the output in that direction the drag scrolls the page
    if (act(state, { type: "scroll", rows: moved > 0 ? 1 : -1 }) === state) {
      dragY.current = touch.clientY;
      return;
    }
    if (event.cancelable) event.preventDefault();
    const rows = Math.trunc(moved / height);
    if (rows === 0) return;
    dragY.current += rows * height;
    dispatch({ type: "scroll", rows });
  });
  useEffect(() => {
    const element = screen.current;
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("touchstart", onTouchStart, { passive: true });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
    };
  }, []);

  return (
    <div className="muxa-window">
      <div className="muxa-window-title-bar">
        <span className="muxa-window-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="muxa-window-title">{sampleProject.dir}: muxa</span>
      </div>
      <div className="muxa-window-body">
        <div
          id="simulator"
          className="muxa-screen"
          ref={screen}
          role="application"
          aria-label="The muxa screen, simulated"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the screen takes keys as the real muxa does, so it must take focus
          tabIndex={0}
          style={{ background: shown.ground }}
          onKeyDown={onKeyDown}
          onClick={onClick}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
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
                          screen.current.focus();
                          send(action);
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
      </div>
    </div>
  );
}

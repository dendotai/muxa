import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  bigKeyStep,
  defaultSizes,
  dimensionOf,
  growth,
  type Handle,
  keyStep,
  layout,
  nudged,
  reset,
  resized,
  widestColumn,
} from "./editor-window-sizes";

/** A corner moves the handles of its two edges at once. */
export type Corner = "bottom-left" | "bottom-right";

const cornerHandles: Record<Corner, Handle[]> = {
  "bottom-left": ["left", "bottom"],
  "bottom-right": ["right", "bottom"],
};

const draggingClass = "resizing-editor-window";

type Drag = {
  parts: { handle: Handle; start: number }[];
  column: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  frame: number | undefined;
};

/**
 * The sizes of the editor window's parts for this visit: the custom properties that carry them to
 * the styles, and what a handle needs to change them with a pointer or with keys.
 */
export function useEditorWindowSizes() {
  const [sizes, setSizes] = useState(defaultSizes);
  const [column, setColumn] = useState(widestColumn);
  const [dragging, setDragging] = useState<Handle | Corner>();
  const columnElement = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(undefined);

  useEffect(() => {
    const element = columnElement.current;
    if (!element) return;
    const measure = () => setColumn(element.getBoundingClientRect().width);
    // An observer first reports with the next frame, and a page in a background tab draws none
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const applyDrag = () => {
    const current = drag.current;
    if (!current) return;
    current.frame = undefined;
    const { parts, dx, dy } = current;
    setSizes((before) =>
      parts.reduce(
        (changed, { handle, start }) =>
          resized(changed, current.column, dimensionOf[handle], start + growth(handle, dx, dy)),
        before,
      ),
    );
  };

  const endDrag = () => {
    const current = drag.current;
    if (!current) return;
    if (current.frame !== undefined) {
      cancelAnimationFrame(current.frame);
      applyDrag();
    }
    drag.current = undefined;
    document.body.classList.remove(draggingClass);
    setDragging(undefined);
  };

  useEffect(
    () => () => {
      if (drag.current?.frame !== undefined) cancelAnimationFrame(drag.current.frame);
      document.body.classList.remove(draggingClass);
    },
    [],
  );

  const now = layout(sizes, column);

  const pointerProps = (name: Handle | Corner, handles: Handle[]) => ({
    "data-dragging": dragging === name || undefined,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = {
        parts: handles.map((handle) => ({ handle, start: now[dimensionOf[handle]].now })),
        column,
        x: event.clientX,
        y: event.clientY,
        dx: 0,
        dy: 0,
        frame: undefined,
      };
      document.body.classList.add(draggingClass);
      setDragging(name);
    },
    onPointerMove: (event: PointerEvent) => {
      const current = drag.current;
      if (!current) return;
      current.dx = event.clientX - current.x;
      current.dy = event.clientY - current.y;
      current.frame ??= requestAnimationFrame(applyDrag);
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
    onDoubleClick: () => setSizes((before) => handles.reduce(reset, before)),
  });

  /** The attributes and listeners of the separator that a visitor drags or moves with keys. */
  const handle = (name: Handle, label: string) => {
    const { now: value, min, max } = now[dimensionOf[name]];
    const horizontalLine = name === "panel" || name === "bottom";
    const [backKey, onKey] = horizontalLine
      ? ["ArrowUp", "ArrowDown"]
      : ["ArrowLeft", "ArrowRight"];
    return {
      role: "separator",
      tabIndex: 0,
      "aria-label": label,
      "aria-orientation": horizontalLine ? ("horizontal" as const) : ("vertical" as const),
      "aria-valuenow": Math.round(value),
      "aria-valuemin": Math.round(min),
      "aria-valuemax": Math.round(max),
      ...pointerProps(name, [name]),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const step = event.shiftKey ? bigKeyStep : keyStep;
        const dimension = dimensionOf[name];
        if (event.key === backKey || event.key === onKey) {
          const along = event.key === onKey ? step : -step;
          const by = horizontalLine ? growth(name, 0, along) : growth(name, along, 0);
          setSizes((before) => nudged(before, column, name, by));
        } else if (event.key === "Home") {
          setSizes((before) => resized(before, column, dimension, min));
        } else if (event.key === "End") {
          setSizes((before) => resized(before, column, dimension, max));
        } else if (event.key === "Enter") {
          setSizes((before) => reset(before, name));
        } else {
          return;
        }
        event.preventDefault();
      },
    };
  };

  /** The listeners of a corner, which only a pointer moves: the keys have the two edges. */
  const corner = (name: Corner) => pointerProps(name, cornerHandles[name]);

  const windowProps = {
    style: {
      "--window-width": sizes.width === undefined ? undefined : `${now.width.now}px`,
      "--window-height": `${now.height.now}px`,
      "--side-bar-width": `${now.sideBar.now}px`,
      "--editor-width": sizes.split === undefined ? undefined : `${now.editor.now}px`,
      "--panel-height": `${now.panel.now}px`,
    } as CSSProperties,
    "data-side-bar-collapsed": now.sideBar.now === 0 || undefined,
    "data-split-chosen": sizes.split !== undefined || undefined,
  };

  return { columnElement, windowProps, handle, corner };
}

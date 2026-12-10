import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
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
  type Room,
  reset,
  resized,
  unmeasuredRoom,
} from "./editor-window-sizes";

const draggingClass = "resizing-editor-window";

type Drag = {
  handle: Handle;
  start: number;
  room: Room;
  x: number;
  y: number;
  dx: number;
  dy: number;
  frame: number | undefined;
};

/**
 * The sizes of the editor window's parts for this visit: the custom properties that carry them to
 * the styles, and what a divider needs to change them with a pointer or with keys. The room is the
 * window's own box, which is the viewport while the window covers the page.
 */
export function useEditorWindowSizes(windowElement: RefObject<HTMLElement | null>) {
  const [sizes, setSizes] = useState(defaultSizes);
  const [room, setRoom] = useState(unmeasuredRoom);
  const [dragging, setDragging] = useState<Handle>();
  const drag = useRef<Drag>(undefined);

  useEffect(() => {
    const element = windowElement.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      // A closed window has no box, and keeps the room it had
      if (width === 0 || height === 0) return;
      setRoom((before) =>
        before.width === width && before.height === height ? before : { width, height },
      );
    };
    // An observer first reports with the next frame, and a page in a background tab draws none
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [windowElement]);

  const applyDrag = () => {
    const current = drag.current;
    if (!current) return;
    current.frame = undefined;
    const { handle, start, dx, dy } = current;
    setSizes((before) =>
      resized(before, current.room, dimensionOf[handle], start + growth(handle, dx, dy)),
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

  const now = layout(sizes, room);

  /** The attributes and listeners of the separator that a visitor drags or moves with keys. */
  const handle = (name: Handle, label: string) => {
    const dimension = dimensionOf[name];
    const { now: value, min, max } = now[dimension];
    const horizontalLine = name === "panel";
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
      "data-dragging": dragging === name || undefined,
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          handle: name,
          start: value,
          room,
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
      onDoubleClick: () => setSizes((before) => reset(before, name)),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const step = event.shiftKey ? bigKeyStep : keyStep;
        if (event.key === backKey || event.key === onKey) {
          const along = event.key === onKey ? step : -step;
          const by = horizontalLine ? growth(name, 0, along) : growth(name, along, 0);
          setSizes((before) => nudged(before, room, name, by));
        } else if (event.key === "Home") {
          setSizes((before) => resized(before, room, dimension, min));
        } else if (event.key === "End") {
          setSizes((before) => resized(before, room, dimension, max));
        } else if (event.key === "Enter") {
          setSizes((before) => reset(before, name));
        } else {
          return;
        }
        event.preventDefault();
      },
    };
  };

  const windowProps = {
    style: {
      "--side-bar-width": `${now.sideBar.now}px`,
      "--editor-width": sizes.split === undefined ? undefined : `${now.editor.now}px`,
      "--panel-height": `${now.panel.now}px`,
    } as CSSProperties,
    "data-side-bar-collapsed": now.sideBar.now === 0 || undefined,
    "data-split-chosen": sizes.split !== undefined || undefined,
  };

  return { windowProps, handle };
}

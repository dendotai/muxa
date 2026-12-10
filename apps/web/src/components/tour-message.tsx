import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { everyTick, thingsToTry } from "@/tour/things-to-try";
import type { TourState } from "@/tour/tour";
import type { Pointer } from "@/tour/virtual-visitor";
import { Icon } from "./editor-window-icons";
import { openFileInEditor, pageTour, shopElement } from "./page-tour";

const installCommand = "bun add -g @den-ai/muxa";
const docsUrl = `${import.meta.env.BASE_URL}docs`;

/** The things to try of the tour's last step, each with its tick once the visitor has done it, and the install command once every one is done. */
function ThingsToTry({ tour }: { tour: TourState }) {
  const [copied, setCopied] = useState(false);
  const copyInstallCommand = () => {
    // A browser that gives the page no clipboard copies nothing
    navigator.clipboard?.writeText(installCommand).then(
      () => setCopied(true),
      () => undefined,
    );
  };
  return (
    <>
      <ul className="tour-things">
        {thingsToTry.map(({ id, text }) => (
          <li key={id} data-done={tour.ticks[id] || undefined}>
            <svg
              className="tour-tick"
              viewBox="0 0 16 16"
              width="16"
              height="16"
              aria-hidden="true"
            >
              {tour.ticks[id] ? (
                <path d="M3.5 8.5l3 3 6-7" />
              ) : (
                <rect x="3" y="3" width="10" height="10" rx="2" />
              )}
            </svg>
            <span>
              {text.map((part) =>
                typeof part === "string" ? (
                  part
                ) : part.opensFile ? (
                  <button
                    key={part.code}
                    type="button"
                    className="tour-file"
                    onClick={() => openFileInEditor(part.opensFile ?? "")}
                  >
                    <code>{part.code}</code>
                  </button>
                ) : (
                  <code key={part.code}>{part.code}</code>
                ),
              )}
              {tour.ticks[id] && <span className="visually-hidden">, done</span>}
            </span>
          </li>
        ))}
      </ul>
      {everyTick(tour.ticks) && (
        <div className="tour-install">
          <code>{installCommand}</code>
          <button type="button" className="tour-copy" onClick={copyInstallCommand}>
            {copied ? "Copied" : "Copy"}
          </button>
          <a href={docsUrl}>Read the docs</a>
        </div>
      )}
    </>
  );
}

const lastStep = (tour: TourState) =>
  tour.message && tour.step === pageTour.steps.length - 1 ? pageTour.steps[tour.step] : undefined;

/** The last step of the tour as a section of the side bar, under the file tree, as a desktop editor lists its own first steps there. A narrow page has it in the message box. */
export function TourSideBarSection({ tour }: { tour: TourState }) {
  const step = lastStep(tour);
  if (!step) return null;
  return (
    <section className="side-bar-tour" aria-label={step.title} aria-live="polite">
      <div className="side-bar-section">
        <Icon name="chevron-down" />
        <span>{step.title}</span>
        <button
          type="button"
          className="side-bar-tour-close"
          aria-label="Close"
          onClick={pageTour.end}
        >
          ×
        </button>
      </div>
      <ThingsToTry tour={tour} />
    </section>
  );
}

/** The room between the line a step is about and the message box under it. */
const lineGap = 8;

/** The message box of the tour's step, inside the window and above the panel, under the code. The last step has it on a narrow page alone, where the side bar is far from the shop. */
export function TourMessage({ tour }: { tour: TourState }) {
  const step = tour.step === undefined ? undefined : pageTour.steps[tour.step];
  const place = useRef<HTMLDivElement>(null);
  const lineInSight = tour.message ? step?.lineInSight : undefined;

  // The place starts under the line the step is about, so the box at its bottom leaves that line in
  // sight. The line's height follows the width of the editor, so each resize measures it again.
  useLayoutEffect(() => {
    const element = place.current;
    const frame = element?.closest(".editor-window");
    const line = frame?.querySelector(`.file-lines li:nth-child(${lineInSight})`);
    if (!element || !frame || !line || lineInSight === undefined) return;
    const measure = () => {
      const top = line.getBoundingClientRect().bottom - frame.getBoundingClientRect().top;
      element.style.setProperty("--tour-message-top", `${Math.round(top) + lineGap}px`);
    };
    measure();
    const resizes = new ResizeObserver(measure);
    resizes.observe(frame);
    resizes.observe(line);
    return () => {
      resizes.disconnect();
      element.style.removeProperty("--tour-message-top");
    };
  }, [lineInSight]);

  if (!step || tour.step === undefined || !tour.message) return null;
  const last = tour.step === pageTour.steps.length - 1;

  return (
    <div
      ref={place}
      className="tour-message-place"
      data-under-code={last ? undefined : true}
      data-last={last || undefined}
    >
      <section className="tour-message" aria-label="Tour" aria-live="polite">
        <button type="button" className="tour-close" aria-label="Close" onClick={pageTour.end}>
          ×
        </button>
        <div className="tour-count">
          {tour.step + 1} of {pageTour.steps.length}
        </div>
        <p className="tour-title">{step.title}</p>
        {step.text && (
          <p className="tour-text">{(tour.failed && step.textAfterFailure) || step.text}</p>
        )}
        {last && <ThingsToTry tour={tour} />}
        {step.button && (
          <div className="tour-buttons">
            <button type="button" className="tour-next" onClick={pageTour.next}>
              {step.button}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

type Place = { x: number; y: number };

/**
 * The pointer of the virtual visitor, drawn over the window. It moves to the middle of the shop's
 * element it presses next, and a ring shows at the press.
 */
export function TourPointer({
  pointer,
  windowElement,
}: {
  pointer: Pointer | undefined;
  windowElement: RefObject<HTMLElement | null>;
}) {
  const [place, setPlace] = useState<Place>();
  const shown = useRef(false);

  useEffect(() => {
    const frame = windowElement.current?.getBoundingClientRect();
    if (!pointer || !frame) {
      shown.current = false;
      setPlace(undefined);
      return;
    }
    const middleOf = (element: Element | null | undefined): Place | undefined => {
      const box = element?.getBoundingClientRect();
      if (!box || box.width === 0) return undefined;
      return { x: box.left + box.width / 2 - frame.left, y: box.top + box.height / 2 - frame.top };
    };
    const target = middleOf(shopElement(pointer.target));
    // A target the shop's page does not have now: the pointer stays where it is
    if (!target) return;
    if (shown.current) {
      setPlace(target);
      if (!pointer.pressed) return;
      // A press can move its own element, as the shop's notice of a failed add does: the pointer follows it
      const follow = setTimeout(() => {
        const moved = middleOf(shopElement(pointer.target));
        if (moved) setPlace(moved);
      }, 150);
      return () => clearTimeout(follow);
    }
    // The first move starts in the middle of the shop's page, once the browser has drawn the pointer there
    shown.current = true;
    setPlace(middleOf(windowElement.current?.querySelector(".preview-page")) ?? target);
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setPlace(target));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [pointer, windowElement]);

  if (!pointer || !place) return null;
  return (
    <svg
      className="tour-pointer"
      data-pressed={pointer.pressed || undefined}
      aria-hidden="true"
      viewBox="0 0 40 40"
      width="40"
      height="40"
      style={{ transform: `translate(${place.x - 8}px, ${place.y - 6}px)` }}
    >
      <g className="tour-pointer-rings">
        <circle cx="8" cy="6" r="13" strokeWidth="1.5" opacity="0.9" />
        <circle cx="8" cy="6" r="20" strokeWidth="1" opacity="0.4" />
      </g>
      <path d="M8 6v17l4.6-4.2 3 6.6 2.9-1.3-3-6.5h6.2z" />
    </svg>
  );
}

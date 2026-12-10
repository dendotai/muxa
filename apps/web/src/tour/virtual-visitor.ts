/** `setTimeout` and `clearTimeout`, or a test's clock. */
export type TourTimer = {
  set(run: () => void, milliseconds: number): unknown;
  clear(handle: unknown): void;
};

/** A link or a button of the shop that the virtual visitor presses. */
export type VisitorTarget =
  /** The link of a product in the list */
  | { type: "product"; productId: string }
  /** "Back to the shop", on every page but the list */
  | { type: "back" }
  /** The `+` of a product in the list */
  | { type: "add"; productId: string };

/** The drawn pointer: the element it moves to or stands on, and whether it presses it now. */
export type Pointer = { target: VisitorTarget; pressed: boolean };

/** The shop as the virtual visitor uses it: the path of the page it shows, and a press on one of its elements. */
export type VisitorShop = {
  path(): string;
  /** The element's own click, so the shop's script sends the request */
  press(target: VisitorTarget): void;
};

/** How long the pointer takes to reach its target. */
export const moveTime = 500;
/** How long the pointer stands on its target before the press, so the eye finds what it presses. */
export const holdTime = 400;
/** The time between a press and the next move while the visitor shops. */
export const restTime = 250;
/** The longer look at the cart's count after a press on `+`. */
export const cartPause = 400;
/** The time from one act to the next once the visitor only looks around. */
export const lookAroundEvery = 2500;
/** How long the virtual visitor waits after a press or a key of the real one. */
export const visitorPause = 5000;

const productId = "mug";

/**
 * The virtual visitor of the shop. It shops in a loop: the product's page, back to the list, `+`
 * on the product, a look at the cart's count, and again. Between `rest` and `goOn` it stands
 * still. After `lookAround` it loads pages only,
 * slowly: the product's page, the list, and again. The page the shop shows decides each act, so a
 * page the real visitor opened is left by its "Back to the shop".
 */
export function createVirtualVisitor({
  shop,
  timer,
  onPointer,
}: {
  shop: VisitorShop;
  timer: TourTimer;
  /** Called with each change of the pointer, and with undefined once the visitor has stopped */
  onPointer: (pointer: Pointer | undefined) => void;
}) {
  let acting = false;
  /** Whether the visitor stands still until `goOn` */
  let resting = false;
  let looksAround = false;
  /** Whether the product's page was opened since the last `+` */
  let viewed = false;
  let waiting: unknown;

  const clearWaiting = () => {
    if (waiting !== undefined) timer.clear(waiting);
    waiting = undefined;
  };
  const after = (milliseconds: number, run: () => void) => {
    waiting = timer.set(() => {
      waiting = undefined;
      run();
    }, milliseconds);
  };

  const nextTarget = (): VisitorTarget => {
    if (shop.path() !== "/") return { type: "back" };
    if (viewed && !looksAround) return { type: "add", productId };
    return { type: "product", productId };
  };

  const act = () => {
    const target = nextTarget();
    onPointer({ target, pressed: false });
    after(moveTime + holdTime, () => {
      onPointer({ target, pressed: true });
      if (target.type === "product") viewed = true;
      if (target.type === "add") viewed = false;
      shop.press(target);
      // The press itself can be the one the visitor rests after
      if (resting) return;
      if (looksAround) after(lookAroundEvery - moveTime - holdTime, act);
      else after(restTime + (target.type === "add" ? cartPause : 0), act);
    });
  };

  return {
    /** Starts the loop from its first act, whatever the visitor did before */
    start() {
      clearWaiting();
      acting = true;
      resting = false;
      looksAround = false;
      viewed = false;
      act();
    },
    /** From the next act on the visitor presses no `+` and acts slowly */
    lookAround() {
      looksAround = true;
    },
    /** A press or a key of the real visitor: the virtual one waits, and then goes on with a new act */
    /** The visitor acts no more, and its pointer rests where it is, until `goOn` */
    rest() {
      if (!acting) return;
      clearWaiting();
      resting = true;
    },
    /** A visitor that rests acts again, from a new act */
    goOn() {
      if (!acting || !resting) return;
      resting = false;
      act();
    },
    pause() {
      if (!acting || resting) return;
      clearWaiting();
      after(visitorPause, act);
    },
    stop() {
      clearWaiting();
      if (!acting) return;
      acting = false;
      onPointer(undefined);
    },
  };
}

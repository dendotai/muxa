/**
 * The editor window as the whole screen: by the browser's full screen, or over the whole page
 * where the browser gives an element none. `scrollBefore` is the page's scroll at the press that
 * asked for it. A page that gets shorter under the window, or a screen that gets higher, leaves the
 * page less to scroll, so the browser moves the page, and does not move it back.
 */
export type WholeScreen = { by?: "browser" | "page"; scrollBefore?: number };

export const noWholeScreen: WholeScreen = {};

/** The press on the green button of a window in its frame, with the page scrolled this far. */
export function asked(scrollY: number): WholeScreen {
  return { scrollBefore: scrollY };
}

/** The window is the whole screen now. A browser that answers late takes over from the page, and the scroll of the press stays. */
export function entered(state: WholeScreen, by: "browser" | "page"): WholeScreen {
  return state.by === by ? state : { ...state, by };
}

/** The window is in its frame again: the state, and the scroll to put the page back at. */
export function left(state: WholeScreen): { state: WholeScreen; scrollTo: number | undefined } {
  return { state: noWholeScreen, scrollTo: state.by ? state.scrollBefore : undefined };
}

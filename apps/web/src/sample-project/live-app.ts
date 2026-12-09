import type { Preview } from "./preview";
import type { AppError, LoadedApp } from "./run-app";

/** What the preview shows: the page of the last load, drawn by `app`, or nothing when no script runs. */
export type LivePage = { load: number; served: boolean; app?: LoadedApp };

export type LiveApp = {
  get(): LivePage;
  /** Calls `listener` after each change, until the returned function is called */
  subscribe(listener: () => void): () => void;
  /** The edited text compiled and ran: this is its script. */
  compiled(app: LoadedApp): void;
  /** The page drew with this script and no error. */
  drawn(app: LoadedApp): void;
  /** This script threw as it drew in the place of another, and the page still shows what the other drew. */
  thrown(app: LoadedApp, error: AppError): void;
  /** This script threw, and the page it drew is gone. */
  crashed(app: LoadedApp, error: AppError): void;
};

/**
 * Which script draws the preview's page as the visitor edits `web/src/App.tsx`.
 *
 * - A new script takes the place of the one on the page at once and keeps the page's state, with no
 *   page load, while the web server runs. One that calls other hooks cannot keep that state, so it
 *   gets a page load. With the web server stopped, the next page load takes the new script.
 * - A script that throws in the place of another gives way to the last script that drew a page,
 *   with no page load either.
 * - A script whose page is gone gets a page load of its own when it took the place of another, and
 *   one that loses that page too gives way to the last script that drew a page.
 *
 * `onError` gets each error of a script; this is where a page hears of them.
 */
export function createLiveApp({
  preview,
  first,
  webRuns,
  onError,
}: {
  preview: Preview;
  first: LoadedApp;
  webRuns: () => boolean;
  onError: (error: AppError) => void;
}): LiveApp {
  let newest = first;
  let lastDrawn = first;
  /** The script the last page load started with */
  let loadedWith = first;
  const { load, served } = preview.get();
  let page: LivePage = { load, served, app: first };
  const listeners = new Set<() => void>();

  const show = (app: LoadedApp | undefined) => {
    const { load, served } = preview.get();
    page = { load, served, app };
    for (const listener of listeners) listener();
  };

  let { resets } = preview.get();
  preview.subscribe(() => {
    // A reset of the preview is the first script again, whatever the visitor's texts made
    if (preview.get().resets !== resets) {
      resets = preview.get().resets;
      newest = first;
      lastDrawn = first;
    }
    loadedWith = newest;
    show(newest);
  });

  return {
    get: () => page,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    compiled(app) {
      newest = app;
      if (!webRuns()) return;
      if (page.app?.hooks === app.hooks) show(app);
      else preview.reload();
    },
    drawn(app) {
      lastDrawn = app;
    },
    thrown(app, error) {
      onError(error);
      // After a page load of its own, a script that throws loses its page and is reported as crashed
      if (app !== page.app || app === lastDrawn || app === loadedWith) return;
      newest = lastDrawn;
      show(lastDrawn);
    },
    crashed(app, error) {
      onError(error);
      if (app !== page.app) return;
      if (app !== loadedWith) {
        preview.reload();
      } else if (app !== lastDrawn) {
        newest = lastDrawn;
        preview.reload();
      } else {
        show(undefined);
      }
    },
  };
}

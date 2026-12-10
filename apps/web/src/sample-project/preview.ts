import type { Program, ProgramLine } from "../simulated-screen";
import type { AppRuntime } from "./run-app";
import { answer, firstShop, type Shop, servePage } from "./shop";

export const previewOrigin = "localhost:5173";

export type PreviewState = {
  /** The paths the preview opened, the one it shows last */
  history: string[];
  /** Counts the page loads, so a reload is a change */
  load: number;
  /** Whether the web server answered the last page load */
  served: boolean;
  /** Counts the resets, so a page load that starts the shop anew is told from any other */
  resets: number;
};

/** A data request of the page as the programs saw it: `status` is undefined when it got no answer. */
export type PreviewRequest = {
  method: string;
  path: string;
  status?: number;
  running: Record<Program, boolean>;
};

/** What the shop's page gets from `fetch`: the part of a `Response` it reads. */
export type PreviewResponse = { ok: boolean; status: number; json(): Promise<unknown> };

/** The preview as a browser: the address with its history, and the requests of the page it shows. */
export type Preview = {
  get(): PreviewState;
  /** Calls `listener` after each page load, until the returned function is called */
  subscribe(listener: () => void): () => void;
  /** A page load of a link or of `location.assign` */
  open(path: string): void;
  back(): void;
  reload(): void;
  /** A data request of the page. It rejects, as `fetch` does, when it gets no answer. */
  fetch(path: string, init?: { method?: string; body?: unknown }): Promise<PreviewResponse>;
  /** Calls `listener` with each data request, after the programs printed its lines, until the returned function is called */
  subscribeRequests(listener: (request: PreviewRequest) => void): () => void;
  /** Resolves once no request waits for its answer */
  idle(): Promise<void>;
  /** From now on a request prints its line. Until then the first page loads without one. */
  firstPageLoaded(): void;
  /**
   * The first page again, with the history and the database as they were at first. The requests of
   * that page print nothing, since the first frame of the screen holds their lines.
   */
  reset(): void;
  /** Whether the history and the database are as they were at first */
  isFirst(): boolean;
};

// A web server answers in a few milliseconds, each time another few; this list repeats.
const pageMilliseconds = [12, 4, 9, 3, 11, 6];

/**
 * A preview on its first page, which the web server has served already. `running` tells which
 * programs run at the time of a request, and `print` takes the lines the programs print. With
 * `firstPagePrinted` the requests of the first page print nothing, since the screen's first frame
 * holds their lines.
 */
export function createPreview({
  running,
  print,
  firstPagePrinted = false,
}: {
  running: () => Record<Program, boolean>;
  print: (lines: ProgramLine[]) => void;
  firstPagePrinted?: boolean;
}): Preview {
  let state: PreviewState = { history: ["/"], load: 0, served: true, resets: 0 };
  let shop: Shop = firstShop;
  let silent = firstPagePrinted;
  /** Set by a reset: the silence ends once the requests of the first page are answered */
  let silentUntilIdle = false;
  let pending = 0;
  let whenIdle: (() => void)[] = [];
  const listeners = new Set<() => void>();
  const requestListeners = new Set<(request: PreviewRequest) => void>();

  const printed = (lines: ProgramLine[]) => {
    if (!silent && lines.length > 0) print(lines);
  };

  const load = (history: string[]) => {
    silent = false;
    silentUntilIdle = false;
    const path = history.at(-1) ?? "/";
    const milliseconds = pageMilliseconds[(state.load + 1) % pageMilliseconds.length] ?? 0;
    const { served, lines } = servePage(running(), path, milliseconds);
    state = { ...state, history, load: state.load + 1, served };
    printed(lines);
    for (const listener of listeners) listener();
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open(path) {
      const { pathname, search } = new URL(path, `http://${previewOrigin}`);
      load([...state.history, pathname + search]);
    },
    back() {
      if (state.history.length > 1) load(state.history.slice(0, -1));
    },
    reload: () => load(state.history),
    async fetch(path, init = {}) {
      const method = (init.method ?? "GET").toUpperCase();
      const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      const programs = running();
      const { shop: next, response, lines } = answer(shop, programs, { method, path, body });
      shop = next;
      printed(lines);
      for (const listener of requestListeners) {
        listener({ method, path, status: response?.status, running: programs });
      }
      pending += 1;
      // The answer comes after the caller's own code, as a real one does
      await Promise.resolve();
      pending -= 1;
      if (pending === 0) {
        for (const resolve of whenIdle) resolve();
        whenIdle = [];
        if (silentUntilIdle) silent = false;
        silentUntilIdle = false;
      }
      if (!response) throw new TypeError("Failed to fetch");
      const { status } = response;
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => structuredClone(response.body),
      };
    },
    subscribeRequests(listener) {
      requestListeners.add(listener);
      return () => {
        requestListeners.delete(listener);
      };
    },
    idle: () =>
      pending === 0 ? Promise.resolve() : new Promise((resolve) => whenIdle.push(resolve)),
    firstPageLoaded() {
      silent = false;
    },
    reset() {
      shop = firstShop;
      silent = true;
      silentUntilIdle = true;
      state = { history: ["/"], load: state.load + 1, served: true, resets: state.resets + 1 };
      for (const listener of listeners) listener();
    },
    isFirst: () => shop === firstShop && state.history.length === 1 && state.history[0] === "/",
  };
}

/** What the shop's script sees of its page: `fetch`, `location` and `history`, each of the preview. */
export function runtimeOf(preview: Preview): AppRuntime {
  return {
    fetch: preview.fetch,
    location: {
      get pathname() {
        return preview.get().history.at(-1) ?? "/";
      },
      assign: preview.open,
      reload: preview.reload,
    },
    history: { back: preview.back },
  };
}

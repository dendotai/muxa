import {
  Component,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterPause, editPause } from "@/sample-project/after-pause";
import { buildTimeApp } from "@/sample-project/build-time-app.gen";
import { editLines } from "@/sample-project/edit-lines";
import { sampleProjectEdits } from "@/sample-project/edits";
import { sampleFiles } from "@/sample-project/files";
import { createLiveApp, type LiveApp } from "@/sample-project/live-app";
import { previewOrigin, runtimeOf } from "@/sample-project/preview";
import {
  type AppError,
  type AppScript,
  appDir,
  appErrorOf,
  appPath,
  firstDrawError,
  type LoadedApp,
  loadApp,
} from "@/sample-project/run-app";
import { shopPreview } from "@/sample-project/shop-preview";
import { running, simulatedScreen } from "@/simulated-screen";
import shopStyles from "@/styles/shop.css?inline";
import { Icon } from "./editor-window-icons";
import { PreviewError, type ShownError } from "./preview-error";

const preview = shopPreview;
const runtime = runtimeOf(preview);

const webRuns = () => running(simulatedScreen.get()).web;

function errorStore() {
  let error: ShownError | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => error,
    set(next: ShownError | undefined) {
      if (next === error) return;
      error = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The error the preview shows over the shop, if any. A visitor closes it, and a page that is not served shows none. */
const shownError = errorStore();
/** The error the shop's files have now, shown or not: one that keeps them from compiling, or the last one their script threw. */
const shopError = errorStore();

/** The error of the shop's files as they are, for a part of the page that draws again when it changes. */
export function useShopError(): AppError | undefined {
  return useSyncExternalStore(shopError.subscribe, shopError.get, shopError.get)?.error;
}

const shopPaths = sampleFiles
  .map(({ path }) => path)
  .filter((path) => path.startsWith(`${appDir}/`));

/** The texts of the shop's files as they are, as one text that differs after any edit of one. */
const shopTexts = () => shopPaths.map((path) => sampleProjectEdits.text(path)).join("\0");

const shownOf = (kind: ShownError["kind"], error: AppError): ShownError => ({
  kind,
  error,
  source: error.file === undefined ? undefined : sampleProjectEdits.text(error.file),
});

/** An error the script threw as it ran. The shop on screen is the last one that drew. */
function onRuntimeError(error: AppError) {
  const shown = shownOf("runtime", error);
  shopError.set(shown);
  shownError.set(shown);
}

/** What the shop's files are as scripts: the files `web/src/App.tsx` reaches, and the `App` or the error. */
type Compiled = { files: string[] } & (LoadedApp | { error: AppError; kind: ShownError["kind"] });

/** The scripts of the texts as the visitor left them. The compiler loads with the first edit. */
async function compiledShop(): Promise<Compiled> {
  const run = (script: AppScript): Compiled => {
    const files = Object.keys(script.modules);
    const error = firstDrawError(script, runtime);
    if (error) return { files, error, kind: "runtime" };
    const loaded = loadApp(script, runtime);
    return "error" in loaded ? { files, ...loaded, kind: "runtime" } : { files, ...loaded };
  };
  if (!shopPaths.some(sampleProjectEdits.isModified)) return run(buildTimeApp.script);
  const { compileApp } = await import("@/sample-project/compile-app");
  const compiled = compileApp(sampleProjectEdits.text);
  return "error" in compiled ? { files: [], ...compiled, kind: "compile" } : run(compiled.script);
}

/**
 * Follows the edits of the files in `web/src` until the returned function is called. The shop is
 * compiled once the visitor pauses, and the web server prints one line for each state of the texts
 * that differs from the last it printed for: the hot reload of the edited file when the shop
 * compiles and `web/src/App.tsx` reaches that file, the error when it does not compile. With the
 * web server stopped, the open page hears of no edit, as a page that lost its server.
 */
function followEdits(liveApp: LiveApp): () => void {
  let edit = 0;
  let editedPath = appPath;
  let printedFor = shopTexts();
  /** The error of the texts as they are, which a page load shows again */
  let compileError: ShownError | undefined;

  const compile = afterPause(editPause, () => {
    const mine = ++edit;
    const path = editedPath;
    const texts = shopTexts();
    compiledShop().then(
      (compiled) => {
        // Older texts that compiled later are no longer the files
        if (mine !== edit) return;
        const failed = "error" in compiled && compiled.kind === "compile";
        compileError = failed ? shownOf("compile", compiled.error) : undefined;
        const shown = "error" in compiled ? shownOf(compiled.kind, compiled.error) : undefined;
        shopError.set(shown);
        if (webRuns()) {
          const printing = failed ? JSON.stringify(compiled.error) : texts;
          if (printing !== printedFor) {
            printedFor = printing;
            const outcome = failed
              ? { compiled: false as const, error: compiled.error }
              : { compiled: true as const };
            if (failed || compiled.files.includes(path)) {
              simulatedScreen.dispatch({
                type: "print",
                lines: editLines(path, running(simulatedScreen.get()), outcome),
              });
            }
          }
          shownError.set(shown);
        }
        if (!("error" in compiled)) liveApp.compiled(compiled);
      },
      // The compiler did not load, so the page keeps the script it has
      () => {},
    );
  });
  const unsubscribeEdits = sampleProjectEdits.subscribe((path) => {
    if (!shopPaths.includes(path)) return;
    editedPath = path;
    compile();
  });
  let { resets } = preview.get();
  const unsubscribePreview = preview.subscribe(() => {
    // A reset: the files have the texts they started with, and no line follows for them
    if (preview.get().resets !== resets) {
      resets = preview.get().resets;
      compile.cancel();
      edit += 1;
      printedFor = shopTexts();
      compileError = undefined;
      shopError.set(undefined);
      shownError.set(undefined);
      return;
    }
    if (!preview.get().served) shownError.set(undefined);
    else if (compileError) shownError.set(compileError);
  });
  return () => {
    compile.cancel();
    unsubscribeEdits();
    unsubscribePreview();
  };
}

class Crashes extends Component<
  { onCrash: (error: unknown) => void; children: ReactNode },
  { crashed: boolean }
> {
  override state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override componentDidCatch(error: unknown) {
    this.props.onCrash(error);
  }

  override render() {
    return this.state.crashed ? null : this.props.children;
  }
}

/**
 * Calls the script's component as a function, so a new script goes on with the state of the last.
 * When a script throws after every hook of the last one ran, the page keeps what the last one drew.
 */
function Script({
  app,
  onDrawn,
  onThrown,
}: {
  app: LoadedApp;
  onDrawn: (app: LoadedApp) => void;
  onThrown: (app: LoadedApp, error: Error) => void;
}) {
  const lastDrawn = useRef<{ node: ReactNode }>(undefined);
  const threw = useRef<LoadedApp>(undefined);
  useEffect(() => {
    if (threw.current === app) return;
    // After the script's own effects, which throw before the timer fires
    const timer = setTimeout(() => onDrawn(app));
    return () => clearTimeout(timer);
  });
  try {
    const node = app.App();
    lastDrawn.current = { node };
    threw.current = undefined;
    return node;
  } catch (error) {
    // A hook of React that waits throws no Error, and a first draw has nothing to keep
    if (!(error instanceof Error) || !lastDrawn.current) throw error;
    threw.current = app;
    queueMicrotask(() => onThrown(app, error));
    return lastDrawn.current.node;
  }
}

/** A link of the shop is a page load of the preview, and no link leaves the product page. */
function followLink(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute("href");
  if (href?.startsWith("/")) preview.open(href);
}

function LivePage({ liveApp, onFirstDraw }: { liveApp: LiveApp; onFirstDraw: () => void }) {
  const { load, served, app } = useSyncExternalStore(liveApp.subscribe, liveApp.get, liveApp.get);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the first draw happens once
  useEffect(onFirstDraw, []);
  if (!served) {
    return (
      <div className="unreachable">
        <h1>This site can't be reached</h1>
        <p>{previewOrigin.replace(/:\d+$/, "")} refused to connect.</p>
      </div>
    );
  }
  if (!app) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the links inside take the click and the keys
    // biome-ignore lint/a11y/useKeyWithClickEvents: Enter on a link is a click
    <div className="app" onClick={followLink} onSubmit={(event) => event.preventDefault()}>
      <Crashes key={load} onCrash={(error) => liveApp.crashed(app, appErrorOf(error))}>
        <Script
          app={app}
          onDrawn={liveApp.drawn}
          onThrown={(thrower, error) => liveApp.thrown(thrower, appErrorOf(error))}
        />
      </Crashes>
    </div>
  );
}

function ShownPreviewError({
  onOpen,
}: {
  onOpen: (file: string, line?: number, column?: number) => void;
}) {
  const shown = useSyncExternalStore(shownError.subscribe, shownError.get, shownError.get);
  if (!shown) return null;
  return <PreviewError shown={shown} onOpen={onOpen} onClose={() => shownError.set(undefined)} />;
}

const firstPage = `<style>${shopStyles}</style><div class="page" inert>${buildTimeApp.firstPage}</div>`;

/**
 * The page of the preview, in a shadow root, so no style of the product page reaches the shop and
 * none of the shop's leaves it. The prerendered HTML holds the shop's first page, which the build
 * made; it takes no click, and the running shop takes its place once it has drawn the same page.
 */
export function PreviewPage({
  onOpenFile,
}: {
  /** A click on the place an error names: the file, with the line and column when they are known */
  onOpenFile: (path: string, line?: number, column?: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const openFile = useRef(onOpenFile);
  openFile.current = onOpenFile;

  useEffect(() => {
    const element = host.current;
    const first = loadApp(buildTimeApp.script, runtime);
    if (!element || "error" in first) return;
    // The parser made the shadow root of the prerendered page; React, drawing with no such page, made none
    const shadow = element.shadowRoot ?? element.attachShadow({ mode: "open" });
    if (!shadow.firstChild) shadow.innerHTML = firstPage;
    const prerendered = shadow.querySelector(".page");
    const live = document.createElement("div");
    live.className = "page";
    live.hidden = true;
    const errorLayer = document.createElement("div");
    errorLayer.className = "error-layer";
    shadow.append(live, errorLayer);
    // A shadow root of its own, so no style of the shop reaches the error
    const errorRoot = errorLayer.attachShadow({ mode: "open" });

    const liveApp = createLiveApp({
      preview,
      first,
      webRuns,
      onError: onRuntimeError,
    });
    const unfollow = followEdits(liveApp);

    // An error the script throws outside a draw, in a click or after an answer, has the name of one of its files in its stack
    const onError = (event: ErrorEvent) => {
      const error = appErrorOf(event.error);
      if (error.file === undefined) return;
      event.preventDefault();
      onRuntimeError(error);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const error = appErrorOf(event.reason);
      if (error.file === undefined) return;
      event.preventDefault();
      onRuntimeError(error);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    let frame = 0;
    const showLive = () => {
      prerendered?.remove();
      live.hidden = false;
      preview.firstPageLoaded();
    };
    // The error boundary reports each caught error to `liveApp`, so React prints none
    const root = createRoot(live, { onCaughtError: () => {} });
    root.render(
      <>
        <LivePage
          liveApp={liveApp}
          onFirstDraw={() => {
            // The answers come first, then React draws them in a task of its own, before the second frame
            preview.idle().then(() => {
              frame = requestAnimationFrame(() => {
                frame = requestAnimationFrame(showLive);
              });
            });
          }}
        />
        {createPortal(
          <ShownPreviewError onOpen={(...place) => openFile.current(...place)} />,
          errorRoot,
        )}
      </>,
    );

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      unfollow();
      // React may be drawing the page this effect belongs to
      setTimeout(() => {
        root.unmount();
        live.remove();
        errorLayer.remove();
      });
    };
  }, []);

  return (
    <div
      className="preview-page"
      ref={host}
      suppressHydrationWarning
      // biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML is the build's own, and a template is the one way to prerender a shadow root
      dangerouslySetInnerHTML={{
        __html: `<template shadowrootmode="open">${firstPage}</template>`,
      }}
    />
  );
}

export function PreviewBar() {
  const { history } = useSyncExternalStore(preview.subscribe, preview.get, preview.get);
  const path = history.at(-1) ?? "/";
  return (
    <div className="preview-bar">
      <button
        type="button"
        className="preview-button"
        aria-label="Back"
        disabled={history.length < 2}
        onClick={preview.back}
      >
        <Icon name="arrow-left" />
      </button>
      <button type="button" className="preview-button" aria-label="Reload" onClick={preview.reload}>
        <Icon name="refresh" />
      </button>
      <span className="preview-url">
        <span className="visually-hidden">Address: </span>
        {previewOrigin}
        {path === "/" ? "" : path}
      </span>
    </div>
  );
}

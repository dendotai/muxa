import {
  Component,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import { buildTimeApp } from "@/sample-project/build-time-app.gen";
import { sampleProjectEdits } from "@/sample-project/edits";
import { sampleFiles } from "@/sample-project/files";
import { createLiveApp, type LiveApp } from "@/sample-project/live-app";
import { createPreview, previewOrigin, runtimeOf } from "@/sample-project/preview";
import {
  type AppError,
  appPath,
  firstDrawError,
  type LoadedApp,
  loadApp,
} from "@/sample-project/run-app";
import { running, simulatedScreen } from "@/simulated-screen";
import shopStyles from "@/styles/shop.css?inline";
import { Icon } from "./editor-window-icons";

const preview = createPreview({
  running: () => running(simulatedScreen.get()),
  print: (lines) => simulatedScreen.dispatch({ type: "print", lines }),
  firstPagePrinted: true,
});
const runtime = runtimeOf(preview);

/**
 * Every error of the visitor's script comes here: a text the compiler cannot parse, with its line
 * and column, and an error the script throws as it runs. The page shows nothing for one yet, and
 * the last script that ran stays on screen.
 */
function onAppError(_error: AppError) {}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const originalSource = sampleFiles.find(({ path }) => path === appPath)?.text;

/** The script of the text as the visitor left it. The compiler loads with the first edit. */
async function scriptOf(source: string): Promise<LoadedApp | { error: AppError }> {
  if (source === originalSource) return loadApp(buildTimeApp.code, runtime);
  const { compileApp } = await import("@/sample-project/compile-app");
  const compiled = compileApp(source);
  if ("error" in compiled) return compiled;
  const error = firstDrawError(compiled.code, runtime);
  return error ? { error } : loadApp(compiled.code, runtime);
}

/** Follows the edits of `web/src/App.tsx` until the returned function is called. */
function followEdits(liveApp: LiveApp): () => void {
  let edit = 0;
  return sampleProjectEdits.subscribe((path) => {
    if (path !== appPath) return;
    const mine = ++edit;
    scriptOf(sampleProjectEdits.text(appPath) ?? "").then(
      (script) => {
        // An older text that compiled later is no longer the file
        if (mine !== edit) return;
        if ("error" in script) onAppError(script.error);
        else liveApp.compiled(script);
      },
      // The compiler did not load, so the page keeps the script it has
      () => {},
    );
  });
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
      <Crashes key={load} onCrash={(error) => liveApp.crashed(app, { message: messageOf(error) })}>
        <Script
          app={app}
          onDrawn={liveApp.drawn}
          onThrown={(thrower, error) => liveApp.thrown(thrower, { message: error.message })}
        />
      </Crashes>
    </div>
  );
}

const firstPage = `<style>${shopStyles}</style><div class="page" inert>${buildTimeApp.firstPage}</div>`;

/**
 * The page of the preview, in a shadow root, so no style of the product page reaches the shop and
 * none of the shop's leaves it. The prerendered HTML holds the shop's first page, which the build
 * made; it takes no click, and the running shop takes its place once it has drawn the same page.
 */
export function PreviewPage() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    const first = loadApp(buildTimeApp.code, runtime);
    if (!element || "error" in first) return;
    // The parser made the shadow root of the prerendered page; React, drawing with no such page, made none
    const shadow = element.shadowRoot ?? element.attachShadow({ mode: "open" });
    if (!shadow.firstChild) shadow.innerHTML = firstPage;
    const prerendered = shadow.querySelector(".page");
    const live = document.createElement("div");
    live.className = "page";
    live.hidden = true;
    shadow.append(live);

    const liveApp = createLiveApp({
      preview,
      first,
      webRuns: () => running(simulatedScreen.get()).web,
      onError: onAppError,
    });
    const unfollow = followEdits(liveApp);

    // An error the script throws outside a draw, in a click or after an answer, has the file's name in its stack
    const ofScript = (error: unknown) =>
      error instanceof Error && (error.stack ?? "").includes(appPath);
    const onError = (event: ErrorEvent) => {
      if (!ofScript(event.error)) return;
      event.preventDefault();
      onAppError({ message: messageOf(event.error) });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      if (!ofScript(event.reason)) return;
      event.preventDefault();
      onAppError({ message: messageOf(event.reason) });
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
      />,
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

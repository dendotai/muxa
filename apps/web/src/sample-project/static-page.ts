import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Preview } from "./preview";
import { runtimeOf } from "./preview";
import { type AppError, loadApp } from "./run-app";

// A page whose state still changes after this many renders never settles
const mostRenders = 20;

/**
 * The HTML of the page the preview shows, once its requests are answered, made with no DOM: the
 * build writes the first page with it, and a test reads a page. A server render runs no effect and
 * keeps no state, so the script gets a `useState` and a `useEffect` that do: each effect runs once,
 * after the render that named it, and the page is rendered again until no state changes. A state is
 * known by its place in the order of the hook calls, so the script must call its hooks in one order.
 */
export async function staticPage(
  code: string,
  preview: Preview,
): Promise<{ html: string } | { error: AppError }> {
  const states: unknown[] = [];
  const effectsRun = new Set<number>();
  let effects: (() => unknown)[] = [];
  let hook = 0;
  let changed = false;

  const stateOf = (initial: unknown) => {
    const at = hook++;
    if (!(at in states)) states[at] = typeof initial === "function" ? initial() : initial;
    const set = (value: unknown) => {
      const next = typeof value === "function" ? value(states[at]) : value;
      if (Object.is(next, states[at])) return;
      states[at] = next;
      changed = true;
    };
    return [states[at], set];
  };
  const afterRender = (effect: () => unknown) => {
    const at = hook++;
    if (effectsRun.has(at)) return;
    effectsRun.add(at);
    effects.push(effect);
  };

  const loaded = loadApp(code, runtimeOf(preview), {
    ...React,
    useState: stateOf,
    useEffect: afterRender,
  } as typeof React);
  if ("error" in loaded) return loaded;

  try {
    for (let render = 0; render < mostRenders; render++) {
      hook = 0;
      changed = false;
      const html = renderToStaticMarkup(createElement(loaded.App));
      for (const effect of effects) effect();
      effects = [];
      await preview.idle();
      // The page's own code after an answer: each step of it is done before a timer fires
      await new Promise((resolve) => setTimeout(resolve));
      if (!changed) return { html };
    }
  } catch (error) {
    return { error: { message: error instanceof Error ? error.message : String(error) } };
  }
  return { error: { message: "The page changes its state at every render" } };
}

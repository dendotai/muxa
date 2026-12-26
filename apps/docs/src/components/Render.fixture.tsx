import "@/styles/app.css";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { RootProvider } from "fumadocs-ui/provider/tanstack";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach } from "vitest";

let mounted: { root: Root; box: HTMLElement }[] = [];

afterEach(() => {
  for (const { root, box } of mounted) {
    root.unmount();
    box.remove();
  }
  mounted = [];
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.removeAttribute("data-package-manager");
});

/** Draws a component in a box of this width, and gives the box */
export function render(node: ReactNode, { width = 1200 } = {}): HTMLElement {
  const box = document.createElement("div");
  box.style.width = `${width}px`;
  document.body.append(box);
  const root = createRoot(box);
  mounted.push({ root, box });
  root.render(node);
  return box;
}

/** Draws a component inside the providers of a docs page: the router and Fumadocs */
export function renderInPage(node: ReactNode, options?: { width?: number }): HTMLElement {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        // The theme provider draws a script, which runs from the built page's HTML. A test draws the page in the browser, where a script never runs, and React warns.
        <RootProvider search={{ enabled: false }} theme={{ enabled: false }}>
          {node}
        </RootProvider>
      ),
    }),
    history: createMemoryHistory(),
  });
  return render(<RouterProvider router={router} />, options);
}

// The route tree `tsr generate` writes, unlike the one the Vite plugin writes, never loads TanStack Start's types, which give a route its `server` handlers.

import { createRouter } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { NotFound } from "@/components/not-found";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    routeTree,
    basepath: import.meta.env.BASE_URL,
    defaultPreload: "intent",
    scrollRestoration: true,
    defaultNotFoundComponent: NotFound,
  });
}

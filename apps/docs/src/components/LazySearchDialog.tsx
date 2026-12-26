import { lazy } from "react";

/** The search code loads after the page, in a file of its own */
export const LazySearchDialog = lazy(() => import("./SearchDialog"));

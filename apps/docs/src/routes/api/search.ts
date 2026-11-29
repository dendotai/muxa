import { source } from "@/lib/source";
import { createFileRoute } from "@tanstack/react-router";
import { createFromSource } from "fumadocs-core/search/server";

const searchServer = createFromSource(source, { language: "english" });

// The prerender writes this index to a static file, which the search dialog downloads and searches in the browser.
export const Route = createFileRoute("/api/search")({
  server: { handlers: { GET: async () => searchServer.staticGET() } },
});

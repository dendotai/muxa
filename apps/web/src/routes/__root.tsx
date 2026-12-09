import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
// A side-effect import, not `page.css?url`: the `?url` link in the prerendered HTML names a file the client build never writes.
import "@/styles/page.css";
import "@/styles/editor-window.css";
import "@/styles/simulated-screen.css";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "muxa" },
      { name: "description", content: "Run your entire dev stack with one concise command." },
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}

import interLatin from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { RootProvider } from "fumadocs-ui/provider/tanstack";
// A side-effect import, not `app.css?url`: the `?url` link in the prerendered HTML names a file the client build never writes.
import "@/styles/app.css";
import { LazySearchDialog } from "@/components/LazySearchDialog";
import { storedPackageManagerScript } from "@/lib/package-manager";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "muxa - Multiple Process Manager" },
      {
        name: "description",
        content:
          "Run all the processes of your dev stack in one terminal, with one command and no config file.",
      },
    ],
    links: [
      // The browser fetches the font with the stylesheet, not after it reads the stylesheet, so Inter is usually there before the first paint.
      {
        rel: "preload",
        href: interLatin,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
    ],
    scripts: [{ children: storedPackageManagerScript }],
  }),
  component: RootComponent,
});

function RootComponent() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="flex min-h-screen flex-col">
        <RootProvider search={{ SearchDialog: LazySearchDialog }}>
          <Outlet />
        </RootProvider>
        <Scripts />
      </body>
    </html>
  );
}

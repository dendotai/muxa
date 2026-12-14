import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { RootProvider } from "fumadocs-ui/provider/tanstack";
// A side-effect import, not `app.css?url`: the `?url` link in the prerendered HTML names a file the client build never writes.
import "@/styles/app.css";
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
          "Run your entire dev stack in multiple virtual terminals with one concise command instead of long config files.",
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
        <RootProvider
          search={{ options: { type: "static", api: `${import.meta.env.BASE_URL}api/search` } }}
        >
          <Outlet />
        </RootProvider>
        <Scripts />
      </body>
    </html>
  );
}

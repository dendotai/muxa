import { createFileRoute, notFound } from "@tanstack/react-router";
import { DocsLayout } from "fumadocs-ui/layouts/spacious";
import { DocsBody, DocsPage, MarkdownCopyButton } from "fumadocs-ui/layouts/spacious/page";
import { Suspense, use } from "react";
import { Actions, ThemeSwitch } from "@/components/layout-slots";
import { useMDXComponents } from "@/components/mdx";
import { agentFiles } from "@/lib/agent-files";
import { baseOptions } from "@/lib/layout.shared";
import { markdownCopyPath } from "@/lib/markdown-links";
import { docs, source } from "@/lib/source";

export const Route = createFileRoute("/$")({
  server: {
    handlers: {
      // The prerender asks for each file with a trailing slash
      GET: async ({ params, next }) =>
        (await agentFiles.serve(`/${params._splat ?? ""}`.replace(/\/$/, ""))) ?? next(),
    },
  },
  component: Page,
  // The loader runs in the browser too, not in a server function: the static server functions of TanStack Start fetch their data from `/__tsr/` at the host root, outside the base path.
  loader: async ({ params }) => {
    const page = source.getPage(params._splat?.split("/").filter(Boolean) ?? []);
    if (!page) throw notFound();
    await docs.getPage(page.path)?.preload();
    return {
      path: page.path,
      markdownUrl: markdownCopyPath(page.url),
      title: page.data.title,
      description: page.data.description,
    };
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.title} | muxa` },
          ...(loaderData.description
            ? [{ name: "description", content: loaderData.description }]
            : []),
        ]
      : [],
  }),
});

// Each content file opens with its own `#` heading, so the page renders no title of its own.
function Content({ path, markdownUrl }: { path: string; markdownUrl: string }) {
  const page = docs.getPage(path);
  if (!page) throw new Error(`unknown page: ${path}`);
  const { toc } = use(page.load());
  const MDX = page.body;
  return (
    <DocsPage toc={toc} tableOfContent={{ single: true, style: "clerk" }}>
      <MarkdownCopyButton markdownUrl={markdownUrl} className="self-start" />
      <DocsBody>
        <MDX components={useMDXComponents()} />
      </DocsBody>
    </DocsPage>
  );
}

// The sidebar tree is built here, not passed through the loader as the Fumadocs template does: `source.serializePageTree()` renders it with React's server renderer, which the browser would then download on the first click.
function Page() {
  const { path, markdownUrl } = Route.useLoaderData();
  return (
    <DocsLayout
      {...baseOptions()}
      tree={source.getPageTree()}
      slots={{ actions: Actions, themeSwitch: ThemeSwitch }}
    >
      <Suspense>
        <Content path={path} markdownUrl={markdownUrl} />
      </Suspense>
    </DocsLayout>
  );
}

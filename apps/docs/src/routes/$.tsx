import { createFileRoute, notFound } from "@tanstack/react-router";
import { DocsLayout } from "fumadocs-ui/layouts/spacious";
import { DocsBody, DocsPage } from "fumadocs-ui/layouts/spacious/page";
import { Suspense, use } from "react";
import { useMDXComponents } from "@/components/mdx";
import { baseOptions } from "@/lib/layout.shared";
import { docs, source } from "@/lib/source";

export const Route = createFileRoute("/$")({
  component: Page,
  // The loader runs in the browser too, not in a server function: the static server functions of TanStack Start fetch their data from `/__tsr/` at the host root, outside the base path.
  loader: async ({ params }) => {
    const page = source.getPage(params._splat?.split("/").filter(Boolean) ?? []);
    if (!page) throw notFound();
    await docs.getPage(page.path)?.preload();
    return {
      path: page.path,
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
function Content({ path }: { path: string }) {
  const page = docs.getPage(path);
  if (!page) throw new Error(`unknown page: ${path}`);
  const { toc } = use(page.load());
  const MDX = page.body;
  return (
    <DocsPage toc={toc} tableOfContent={{ single: true, style: "clerk" }}>
      <DocsBody>
        <MDX components={useMDXComponents()} />
      </DocsBody>
    </DocsPage>
  );
}

// The sidebar tree is built here, not passed through the loader as the Fumadocs template does: `source.serializePageTree()` renders it with React's server renderer, which the browser would then download on the first click.
function Page() {
  const { path } = Route.useLoaderData();
  return (
    <DocsLayout {...baseOptions()} tree={source.getPageTree()}>
      <Suspense>
        <Content path={path} />
      </Suspense>
    </DocsLayout>
  );
}

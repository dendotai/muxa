import { pages, pageTree } from "virtual:page-data";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { DocsLayout } from "fumadocs-ui/layouts/spacious";
import { DocsBody, DocsPage, MarkdownCopyButton } from "fumadocs-ui/layouts/spacious/page";
import { Suspense, use } from "react";
import { Actions, ThemeSwitch } from "@/components/layout-slots";
import { useMDXComponents } from "@/components/mdx";
import { agentFiles } from "@/lib/agent-files";
import { baseOptions } from "@/lib/layout.shared";
import { markdownCopyPath } from "@/lib/markdown-links";
import { docsClient } from "@/lib/source";

export const Route = createFileRoute("/$")({
  server: {
    handlers: {
      // The prerender asks for each file with a trailing slash
      GET: async ({ params, next }) =>
        (await agentFiles.serve(`/${params._splat ?? ""}`.replace(/\/$/, ""))) ?? next(),
    },
  },
  component: Page,
  loader: async ({ params }) => {
    const url = `/${params._splat?.split("/").filter(Boolean).join("/") ?? ""}`;
    const page = pages[url];
    if (!page) throw notFound();
    await docsClient.getPage(page.path)?.preload();
    return { ...page, markdownUrl: markdownCopyPath(url) };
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
  const page = docsClient.getPage(path);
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

function Page() {
  const { path, markdownUrl } = Route.useLoaderData();
  return (
    <DocsLayout
      {...baseOptions()}
      tree={pageTree}
      slots={{ actions: Actions, themeSwitch: ThemeSwitch }}
    >
      <Suspense>
        <Content path={path} markdownUrl={markdownUrl} />
      </Suspense>
    </DocsLayout>
  );
}

import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";

export const docs = defineDocs({
  dir: "content/docs",
  docs: {
    async: true,
    postprocess: {
      includeProcessedMarkdown: {
        // A heading id (`## Synopsis [#synopsis]`) is Fumadocs syntax, not Markdown
        headingIds: false,
        // A lowercase tag in a page is HTML (`<img>`): the copy keeps its content and drops the tag
        filterElement: (node) =>
          (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") &&
          /^[a-z]/.test(node.name ?? "")
            ? "children-only"
            : true,
      },
    },
  },
});

/** The compiled content of each page, for the browser; frontmatter and meta files come from `virtual:page-data` */
export const docsClient = docs.client();

export const source = loader({
  source: docs.toFumadocsSource(),
  baseUrl: "/",
});

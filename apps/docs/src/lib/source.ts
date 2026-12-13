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
        // An HTML tag in a page (`<div className="code-nowrap">`) only styles its content
        filterElement: (node) =>
          (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") &&
          /^[a-z]/.test(node.name ?? "")
            ? "children-only"
            : true,
      },
    },
  },
});

export const source = loader({
  source: docs.toFumadocsSource(),
  baseUrl: "/",
});

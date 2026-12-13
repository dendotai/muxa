import { llms } from "fumadocs-core/source";
import { basePath } from "../../base-path";
import { markdownComponents } from "./markdown-components";
import { linkMarkdownCopies } from "./markdown-links";
import { source } from "./source";

/** `/llms.txt`, which lists every page, and each page's Markdown copy */
export const agentFiles = llms(source, {
  renderUrl: (item) => `${basePath}${item.url}`,
  // `getText("processed")` renders with the props the page has, and with no `components` each one keeps its JSX tag
  renderPage: async (page) => {
    const withComponents = source.getPage(page.slugs, {
      props: { components: markdownComponents },
    });
    if (!withComponents) throw new Error(`unknown page: ${page.url}`);
    return linkMarkdownCopies(await withComponents.data.getText("processed"));
  },
});

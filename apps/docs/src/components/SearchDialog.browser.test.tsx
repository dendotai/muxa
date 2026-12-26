import { createSearchAPI } from "fumadocs-core/search/server";
import { SearchProvider } from "fumadocs-ui/contexts/search";
import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LazySearchDialog } from "./LazySearchDialog";
import { renderInPage } from "./Render.fixture";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("the search finds a page in the index the build wrote", async () => {
  vi.stubEnv("BASE_URL", "/muxa/docs/");
  const index = createSearchAPI("advanced", {
    language: "english",
    indexes: [
      {
        id: "docker",
        title: "Docker",
        url: "/guides/docker",
        structuredData: { headings: [], contents: [{ heading: undefined, content: "containers" }] },
      },
    ],
  });
  const fetched = vi.spyOn(window, "fetch").mockImplementation(() => index.staticGET());

  renderInPage(<SearchProvider SearchDialog={LazySearchDialog}>page</SearchProvider>);
  await expect.element(page.getByText("page")).toBeVisible();
  await userEvent.keyboard("{Control>}k{/Control}");
  await userEvent.fill(page.getByRole("combobox"), "docker");

  await expect.element(page.getByRole("option", { name: "Docker" })).toBeVisible();
  expect(fetched).toHaveBeenCalledWith("/muxa/docs/api/search");
});

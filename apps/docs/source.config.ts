import { defineConfig } from "fumadocs-mdx/config";
import { remarkPackageManagerCommands } from "./src/lib/remark-package-manager-commands";

export default defineConfig({
  mdxOptions: { remarkPlugins: [remarkPackageManagerCommands] },
});

// The docs are served under this path on their host. Vite's `base` and the staged Wrangler assets read it; app code reads it as `import.meta.env.BASE_URL`.
export const basePath = "/muxa/docs";

// The product page takes this path in its own app (#102); until then the docs build sends it to the docs.
export const siteRoot = "/muxa";

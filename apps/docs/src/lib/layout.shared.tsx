import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: <span className="font-semibold">muxa</span> },
    githubUrl: "https://github.com/dendotai/muxa",
  };
}

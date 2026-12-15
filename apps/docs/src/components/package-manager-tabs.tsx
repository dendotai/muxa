import { Tab as FumadocsTab, Tabs as FumadocsTabs } from "fumadocs-ui/components/tabs";
import { type ComponentProps, createContext, type ReactNode, use } from "react";
import { packageManagerGroup, packageManagers, usePackageManagerTabs } from "@/lib/package-manager";
import type { PackageManager } from "@/lib/package-manager-commands";
import { InlineCode } from "./inline-code";

const InPackageManagerTabs = createContext(false);

export function Tabs(props: ComponentProps<typeof FumadocsTabs>) {
  return (
    <InPackageManagerTabs value={false}>
      <FumadocsTabs {...props} />
    </InPackageManagerTabs>
  );
}

/** One tab per package manager, with no tab row: the switch in the top bar picks the tab */
export function PackageManagerTabs({ children }: { children: ReactNode }) {
  return (
    <InPackageManagerTabs value={true}>
      <FumadocsTabs
        groupId={packageManagerGroup}
        persist
        items={packageManagers.map(([, label]) => label)}
        {...usePackageManagerTabs()}
        // Alone in a tab of the page (the Introduction's Examples), it fills the tab as a code block does
        className="[&>[role=tablist]]:hidden [[role=tabpanel]>&:only-child]:-m-4 [[role=tabpanel]>&:only-child]:border-none"
      >
        {children}
      </FumadocsTabs>
    </InPackageManagerTabs>
  );
}

export interface TabProps extends ComponentProps<typeof FumadocsTab> {
  /** Set where the build wrote the tab from an npm command (`remark-package-manager-commands.ts`) */
  commandOf?: PackageManager;
}

// Each command stays in the built page, so app.css can show the stored pick before React runs.
export function Tab({ commandOf: _, ...props }: TabProps) {
  if (!use(InPackageManagerTabs)) return <FumadocsTab {...props} />;
  return <FumadocsTab {...props} keepMounted data-pm-panel={props.value?.toLowerCase()} />;
}

/** A command in a sentence, as each package manager writes it; app.css shows the picked one */
export function PackageManagerCode(commands: Record<PackageManager, string>) {
  return packageManagers.map(([manager]) => (
    <InlineCode key={manager} data-pm-label={manager}>
      {commands[manager]}
    </InlineCode>
  ));
}

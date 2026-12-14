import { Tab as FumadocsTab, Tabs as FumadocsTabs } from "fumadocs-ui/components/tabs";
import { type ComponentProps, createContext, use } from "react";
import { packageManagerGroup, usePackageManagerTabs } from "@/lib/package-manager";

const InPackageManagerTabs = createContext(false);

// A package-manager tab set shows no tab row: the switch in the top bar picks its tab.
export function Tabs(props: ComponentProps<typeof FumadocsTabs>) {
  if (props.groupId !== packageManagerGroup) return <FumadocsTabs {...props} />;
  return <PackageManagerTabs {...props} />;
}

function PackageManagerTabs(props: ComponentProps<typeof FumadocsTabs>) {
  return (
    <InPackageManagerTabs value={true}>
      <FumadocsTabs {...props} {...usePackageManagerTabs()} className="[&>[role=tablist]]:hidden" />
    </InPackageManagerTabs>
  );
}

// Each command stays in the built page, so app.css can show the stored pick before React runs.
export function Tab(props: ComponentProps<typeof FumadocsTab>) {
  if (!use(InPackageManagerTabs)) return <FumadocsTab {...props} />;
  return <FumadocsTab {...props} keepMounted data-pm-panel={props.value?.toLowerCase()} />;
}

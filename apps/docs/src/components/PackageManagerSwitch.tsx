import { Tabs, TabsList, TabsTrigger } from "fumadocs-ui/components/ui/tabs";
import { ChevronDown } from "lucide-react";
import { useRef } from "react";
import { packageManagerGroup, packageManagers, usePackageManagerTabs } from "@/lib/package-manager";

function Triggers() {
  return packageManagers.map(([value, label]) => (
    <TabsTrigger
      key={value}
      value={value}
      data-pm-tab={value}
      className="pm-tab flex h-7 items-center rounded-full px-2.5 text-xs font-medium text-fd-muted-foreground outline-hidden transition-colors hover:text-fd-foreground focus-visible:ring-2 focus-visible:ring-fd-ring"
    >
      {label}
    </TabsTrigger>
  ));
}

// The one control that picks the package manager: the docs' tab sets show no tab row of their own.
export function PackageManagerSwitch({ className }: { className?: string }) {
  return (
    <Tabs groupId={packageManagerGroup} persist {...usePackageManagerTabs()} className={className}>
      <TabsList
        aria-label="Package manager"
        className="flex rounded-full border bg-fd-secondary p-0.5"
      >
        <Triggers />
      </TabsList>
    </Tabs>
  );
}

// The phone's sidebar drawer has room for one name in its top row: the picked manager, which opens the phone's own list.
// A pick goes through the group's hidden tabs, because only a tab click tells every tab set of the group and stores the pick.
export function PackageManagerSelect({ className }: { className?: string }) {
  const state = usePackageManagerTabs();
  const tabs = useRef<HTMLDivElement>(null);
  return (
    <Tabs
      ref={tabs}
      groupId={packageManagerGroup}
      persist
      {...state}
      className={`relative rounded-full has-[select:focus-visible]:ring-2 has-[select:focus-visible]:ring-fd-ring ${className ?? ""}`}
    >
      <TabsList className="hidden">
        <Triggers />
      </TabsList>
      <span
        aria-hidden
        className="flex h-7 items-center gap-1 rounded-full border ps-3 pe-2 text-xs font-medium text-fd-foreground"
      >
        {packageManagers.map(([pm, label]) => (
          <span key={pm} data-pm-label={pm}>
            {label}
          </span>
        ))}
        <ChevronDown className="size-3.5 text-fd-muted-foreground" />
      </span>
      <select
        aria-label="Package manager"
        value={state.value}
        onChange={(event) =>
          tabs.current
            ?.querySelector<HTMLButtonElement>(`[data-pm-tab="${event.target.value}"]`)
            ?.click()
        }
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      >
        {packageManagers.map(([pm, label]) => (
          <option key={pm} value={pm}>
            {label}
          </option>
        ))}
      </select>
    </Tabs>
  );
}

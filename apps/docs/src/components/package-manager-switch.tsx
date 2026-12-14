import { Tabs, TabsList, TabsTrigger } from "fumadocs-ui/components/ui/tabs";
import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import { packageManagerGroup, packageManagers, showPackageManager } from "@/lib/package-manager";

const triggerClass =
  "pm-tab flex h-7 items-center rounded-full px-2.5 text-xs font-medium text-fd-muted-foreground outline-hidden transition-colors hover:text-fd-foreground focus-visible:ring-2 focus-visible:ring-fd-ring";

function Triggers() {
  return packageManagers.map(([value, label]) => (
    <TabsTrigger
      key={value}
      value={value}
      data-pm-tab={value}
      onClick={() => showPackageManager(value)}
      className={triggerClass}
    >
      {label}
    </TabsTrigger>
  ));
}

// The one control that picks the package manager: the docs' tab sets show no tab row of their own.
export function PackageManagerSwitch({ className }: { className?: string }) {
  return (
    <Tabs groupId={packageManagerGroup} persist defaultValue="bun" className={className}>
      <TabsList
        aria-label="Package manager"
        className="flex rounded-full border bg-fd-secondary p-0.5"
      >
        <Triggers />
      </TabsList>
    </Tabs>
  );
}

// The phone's top bar has room for one name: the picked manager, which opens the phone's own list. A pick goes through the
// group's hidden tabs, because only a tab click tells every tab set of the group and stores the pick.
export function PackageManagerSelect({ className }: { className?: string }) {
  const [value, setValue] = useState("bun");
  const tabs = useRef<HTMLDivElement>(null);
  return (
    <Tabs
      ref={tabs}
      groupId={packageManagerGroup}
      persist
      value={value}
      onValueChange={setValue}
      className={`relative ${className ?? ""}`}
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
        value={value}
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

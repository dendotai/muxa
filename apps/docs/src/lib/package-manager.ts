import { useState } from "react";

// The docs' package-manager tab sets share one Fumadocs tab group. Fumadocs stores the pick under the group id, and a value is a
// tab label in lower case. src/styles/app.css names each value too (package-manager.test.ts keeps the two in step).
export const packageManagerGroup = "package-manager";

export const packageManagers = [
  ["bun", "Bun"],
  ["pnpm", "pnpm"],
  ["npm", "npm"],
  ["yarn", "Yarn"],
] as const;

export const defaultPackageManager = packageManagers[0][0];

// The built page holds the default picked, and Fumadocs reads the stored pick only once React runs. Before that, the
// `<html>` element carries the stored pick, and app.css shows that manager's tab and commands.
export const pickedPackageManagerAttribute = "data-package-manager";

function showPackageManager(value: string) {
  document.documentElement.setAttribute(pickedPackageManagerAttribute, value);
}

// Script source for <head>, run before the page paints. It reads the pick where Fumadocs reads it: this tab's session
// first, then the browser. A value outside the list would hide every command, so it is left to Fumadocs.
export const storedPackageManagerScript = `try{var v=sessionStorage.getItem("${packageManagerGroup}")||localStorage.getItem("${packageManagerGroup}");if(${JSON.stringify(packageManagers.map(([value]) => value))}.indexOf(v)>=0)document.documentElement.setAttribute("${pickedPackageManagerAttribute}",v)}catch(e){}`;

// The state of one package-manager tab set, for Fumadocs' controlled `Tabs`. Every change (a click, another tab set of the
// group, a link to a heading inside a tab) also moves the pick on `<html>`, which app.css follows over Fumadocs' own state.
export function usePackageManagerTabs() {
  const [value, setValue] = useState<string>(defaultPackageManager);
  return {
    value,
    onValueChange(next: string) {
      setValue(next);
      showPackageManager(next);
    },
  };
}

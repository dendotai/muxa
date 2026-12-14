// The docs' package-manager tab sets share one Fumadocs tab group. Fumadocs stores the pick under the group id, and a value is a
// tab label in lower case.
export const packageManagerGroup = "package-manager";

export const packageManagers = [
  ["bun", "Bun"],
  ["pnpm", "pnpm"],
  ["npm", "npm"],
  ["yarn", "Yarn"],
] as const;

// The built page holds Bun picked, and Fumadocs reads the stored pick only once React runs. Before that, the `<html>` element
// carries the stored pick, and app.css shows that manager's tab and commands, so a reload never shows Bun first.
const attribute = "data-package-manager";

export function showPackageManager(value: string) {
  document.documentElement.setAttribute(attribute, value);
}

// Runs in <head> before the page paints. It reads the pick where Fumadocs reads it: this tab's session first, then the browser.
// A value outside the list would hide every command, so it is left to Fumadocs.
export const showStoredPackageManager = `try{var v=sessionStorage.getItem("${packageManagerGroup}")||localStorage.getItem("${packageManagerGroup}");if(${JSON.stringify(packageManagers.map(([value]) => value))}.indexOf(v)>=0)document.documentElement.setAttribute("${attribute}",v)}catch(e){}`;

import { ThemeSwitch as FumadocsThemeSwitch } from "fumadocs-ui/layouts/shared/slots/theme-switch";
import { HeaderActions } from "fumadocs-ui/layouts/spacious/slots/actions";
import type { ComponentProps } from "react";
import { PackageManagerSelect, PackageManagerSwitch } from "@/components/package-manager-switch";

// The top bar of the page on a wide screen: the switch, then the GitHub icon and the site menu.
export function Actions({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={["flex items-center gap-2", className].join(" ")} {...props}>
      <PackageManagerSwitch />
      <HeaderActions />
    </div>
  );
}

// The spacious layout draws this slot only in the phone's sidebar drawer, in its top row; the site menu on a wide screen
// draws its own theme control. So the drawer gets the package manager beside the light/dark toggle.
export function ThemeSwitch(props: ComponentProps<typeof FumadocsThemeSwitch>) {
  return (
    <div className="flex items-center gap-2">
      <PackageManagerSelect />
      <FumadocsThemeSwitch {...props} />
    </div>
  );
}

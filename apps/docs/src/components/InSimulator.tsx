import { Check } from "lucide-react";

/** A cell of the Keys tables' column In the simulator: a check mark when the simulated screen has the key, and to the eye nothing when it lacks it */
export function InSimulator({ has = false }: { has?: boolean }) {
  return has ? (
    <Check role="img" aria-label="Yes" className="inline size-4 text-fd-foreground" />
  ) : (
    <span className="sr-only">No</span>
  );
}

/**
 * The header of that column: a dotted underline and a hover text say what "the simulator" is, as
 * an abbreviation does. A phone has no hover, so a tap scrolls to the simulator.
 */
export function InSimulatorHeader() {
  return (
    <a
      href="#simulator"
      title="The simulated muxa screen at the top of this page"
      className="cursor-help font-[inherit]! text-inherit no-underline [border-bottom:1px_dotted_currentColor]"
    >
      In the simulator
    </a>
  );
}

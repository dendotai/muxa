/** How long after the last key an edit takes effect, so a burst of typing is one edit. */
export const editPause = 200;

/**
 * A function that calls `run` once, `milliseconds` after its own last call. `cancel` drops a call
 * that still waits.
 */
export function afterPause(
  milliseconds: number,
  run: () => void,
): (() => void) & { cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => clearTimeout(timer);
  return Object.assign(
    () => {
      cancel();
      timer = setTimeout(run, milliseconds);
    },
    { cancel },
  );
}

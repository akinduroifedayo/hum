/**
 * The new look's switch (DESIGN.md "New look, behind the switch", #1345).
 * It is a build setting, off unless `VITE_HUM_LOOK=next`, so no address,
 * stored choice or role can turn it on.
 */
export function applyLook(
  root: { dataset: DOMStringMap },
  setting: string | undefined,
): void {
  if (setting === "next") root.dataset.look = "next";
}

export function lookIsNext(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement?.dataset?.look === "next"
  );
}

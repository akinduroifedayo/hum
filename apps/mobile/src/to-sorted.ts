/**
 * The phone's Hermes has every other copying array method but this one, and
 * shared code calls it: without it the Work report closed the app when Hum's
 * records start inside its dates (#1707).
 */
export function fillToSorted(prototype: unknown[]) {
  if (typeof prototype.toSorted === "function") return;
  Object.defineProperty(prototype, "toSorted", {
    configurable: true,
    writable: true,
    value(this: unknown[], compare?: (a: unknown, b: unknown) => number) {
      return Array.from(this).sort(compare);
    },
  });
}

fillToSorted(Array.prototype);

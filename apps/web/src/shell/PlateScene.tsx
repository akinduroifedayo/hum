import { useState } from "react";

/** Views whose scene has built this session (DESIGN.md › Motion › Plate scene build). */
const built = new Set<string>();

/**
 * The Plate empty scene for a whole-view empty state (DESIGN.md › Empty,
 * Loading, Error and Offline): 200 px on web, light or dark file to match the
 * plate it sits on. It builds once per view per session, then shows at once.
 */
export function PlateScene({ view }: { view: string }) {
  const [building] = useState(() => {
    const first = !built.has(view);
    built.add(view);
    return first;
  });
  return (
    <div
      className={`plate-scene${building ? " is-building" : ""}`}
      aria-hidden="true"
    />
  );
}

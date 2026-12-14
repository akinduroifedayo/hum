/**
 * The asset's PMs section: the list, or one line when the asset has none.
 * Until the phone holds the site's PM records it can't say there are none,
 * so a builder sees only `+ New PM` and anyone else no section.
 */
export function assetPmsLook(at: {
  held: boolean;
  rows: number;
  build: boolean;
}): "list" | "none" | "add" | "hidden" {
  if (at.rows > 0) return "list";
  if (at.held) return "none";
  return at.build ? "add" : "hidden";
}

/**
 * The on/off line under the list, only while the PMs are fresh copies from
 * the type; it mentions switching only when the button is there to press.
 */
export function assetPmsFoot(at: {
  copied: boolean;
  rows: number;
  build: boolean;
  online: boolean;
  denied: boolean;
}): { maySwitch: boolean } | null {
  if (!at.copied || at.rows === 0) return null;
  return { maySwitch: at.build && at.online && !at.denied };
}

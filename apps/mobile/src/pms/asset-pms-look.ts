export function assetPmsLook(at: {
  held: boolean;
  rows: number;
  build: boolean;
}): "list" | "none" | "add" | "hidden" {
  if (at.rows > 0) return "list";
  if (at.held) return "none";
  return at.build ? "add" : "hidden";
}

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

import { assetTypeDrawingPath } from "@hum/session";

/**
 * A SIG-02 orthographic line drawing in its tile. No drawing draws the
 * fallback datum in a dashed tile, so an unassigned type never looks broken.
 * The stroke is 1.55px at list sizes and 1.4px at nameplate sizes (DESIGN.md #54).
 */
export function Drawing({
  id,
  size,
  muted = false,
  className = "",
}: {
  id: string | null;
  size: 24 | 36 | 48;
  muted?: boolean;
  className?: string;
}) {
  const glyph = size === 24 ? 16 : size === 36 ? 22 : 28;
  return (
    <span
      className={`at-tile is-${size}${id === null ? " is-fallback" : ""}${muted ? " is-muted" : ""}${className ? ` ${className}` : ""}`}
      aria-hidden="true"
    >
      <svg
        width={glyph}
        height={glyph}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={size === 24 ? 1.55 : 1.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d={assetTypeDrawingPath(id)} />
      </svg>
    </span>
  );
}

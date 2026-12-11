// Hum's icons for the copied parts (#881). BoardUI draws Remix icons; Hum
// takes its own (`shell/Icon.tsx`, from `brand/icons/`). Glyphs Hum's set
// lacks are made here: a minus drawn in the same 24px, round-capped stroke,
// and the up and left chevrons turned from Hum's own.
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";
import { cx } from "./cx.ts";

export type GlyphId = IconId | "minus" | "chevron-up" | "chevron-left";

/** Navigation glyphs mirror in right-to-left; status and media glyphs don't. */
const DIRECTIONAL = new Set<GlyphId>([
  "chevron-right",
  "chevron-left",
  "sign-out",
]);

export function Glyph({
  id,
  size = 16,
  className,
}: {
  id: GlyphId;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-flex shrink-0 items-center justify-center",
        DIRECTIONAL.has(id) && "rtl:-scale-x-100",
        className,
      )}
    >
      {id === "minus" ? (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M5.5 12h13" />
        </svg>
      ) : (
        <span
          className={cx(
            "inline-flex",
            id === "chevron-up" && "rotate-180",
            id === "chevron-left" && "-scale-x-100",
          )}
        >
          <Icon
            id={
              id === "chevron-up"
                ? "chevron-down"
                : id === "chevron-left"
                  ? "chevron-right"
                  : id
            }
            size={size}
          />
        </span>
      )}
    </span>
  );
}

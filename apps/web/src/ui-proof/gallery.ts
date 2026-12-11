import { actions } from "./gallery/actions.tsx";
import { choice } from "./gallery/choice.tsx";
import { fields } from "./gallery/fields.tsx";
import { overlays } from "./gallery/overlays.tsx";
import { status } from "./gallery/status.tsx";
import { type GalleryEntry, PARTS, type PartName } from "./parts.ts";

/**
 * The proof page's registry (#881): every copied part, the states it is
 * shown in, and how to draw it in one. Typed so a part missing from the
 * groups fails the typecheck.
 */
const entries = {
  ...actions,
  ...status,
  ...choice,
  ...fields,
  ...overlays,
} satisfies Record<PartName, Omit<GalleryEntry, "part">>;

export const gallery: readonly GalleryEntry[] = PARTS.map((part) => ({
  part,
  ...entries[part],
}));

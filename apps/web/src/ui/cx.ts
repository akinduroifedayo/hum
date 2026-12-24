// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { extendTailwindMerge } from "tailwind-merge";

/**
 * Hum's theme names from `theme.css` that tailwind-merge cannot see:
 * type steps (`text-body`), radii and shadows that are not t-shirt sizes
 * (`rounded-sheet`, `shadow-modal`) and the drawer curve. Listed so a later
 * class of the same kind replaces an earlier one, and a type step beside a
 * text colour is not dropped as a conflict.
 */
const TEXT_STEPS = [
  "body",
  "row-title",
  "label",
  "title-section",
  "meta",
  "pill",
  "help",
] as const;

/** Merges class names; the last of two conflicting utilities wins. */
export const cx = extendTailwindMerge({
  extend: {
    theme: {
      text: [...TEXT_STEPS],
      radius: ["tag", "status", "action", "sheet"],
      shadow: ["sheet", "float", "modal"],
      ease: ["drawer"],
    },
  },
});

// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { extendTailwindMerge } from "tailwind-merge";

/**
 * Hum's type steps from `theme.css` (`text-body`, `text-pill`, …). Listed so
 * tailwind-merge, which cannot see the theme, keeps them beside a text colour
 * instead of dropping one as a conflict.
 */
const TEXT_STEPS = [
  "body",
  "row-title",
  "title-section",
  "meta",
  "pill",
  "help",
] as const;

/** Merges class names; the last of two conflicting utilities wins. */
export const cx = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: [...TEXT_STEPS] }],
    },
  },
});

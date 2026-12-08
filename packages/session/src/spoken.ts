import { t } from "@hum/i18n/session";

/**
 * Screen-reader text for a visible line (DESIGN.md, Plan block ›
 * *Screen-reader text for Day and shift*, #547): the visible text stays as it
 * is, and VoiceOver, TalkBack and web screen readers hear it with commas, never
 * "dot" or "middle dot", and with ranges read as "to", never "en dash".
 *
 * - `·` between parts, and a line break between stacked parts, become the
 *   catalog's separator (`, `); a part that ends a sentence runs on with a
 *   space.
 * - A dash or arrow with text on both sides is a range: `06:00–14:00`,
 *   `Mon–Fri`, `Mon 7 Dec – Fri 11 Dec`, `06:02 → 10:40` read `… to …`, and a
 *   leading arrow (`→ Crew B`) reads `to Crew B`.
 * - A dash standing alone for an empty value (`Restarted –`, `Readiness —`,
 *   `—`) reads as the catalog's word for none; a screen with its own empty
 *   phrase in DESIGN.md passes that instead (`Restarted not yet`). An em dash inside a sentence is a pause and stays.
 *
 * Text without any of these comes back unchanged, and spoken text passes
 * through again unchanged, so applying it twice is harmless.
 */
export function spokenText(visible: string): string;
export function spokenText(visible: string | undefined): string | undefined;
export function spokenText(visible: string | undefined): string | undefined {
  if (visible === undefined || !spokenMarks.test(visible)) return visible;
  const to = t("session.spoken.to");
  const none = t("session.spoken.none");
  const separator = t("session.spoken.separator");
  const parts = visible
    .split(/\s*(?:·|\n)\s*/)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => {
      if (part === "–" || part === "—") return none;
      return part
        .replace(/(?<=\S)\s*[–→]\s*(?=\S)/g, ` ${to} `)
        .replace(/^→\s*/, `${to} `)
        .replace(/\s*→$/, "")
        .replace(/^–\s*/, `${none} `)
        .replace(/\s+[–—]$/, ` ${none}`);
    });
  // A part that already ends a sentence (typed notes over several lines)
  // runs on with a space, not a comma after its full stop.
  return parts.reduce(
    (spoken, part) =>
      spoken === ""
        ? part
        : `${spoken}${/[.!?:;,]$/.test(spoken) ? " " : separator}${part}`,
    "",
  );
}

/** The screen-reader text for parts shown joined by `·` or stacked. */
export function spokenParts(parts: readonly string[]): string {
  return spokenText(parts.join("\n"));
}

/** True when the visible text has something a screen reader would misread. */
export function needsSpoken(visible: string): boolean {
  return spokenMarks.test(visible);
}

const spokenMarks = /[·–→\n]|(?:^|\s)—\s*$/;

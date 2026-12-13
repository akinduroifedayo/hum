import { type PmDraftPage, readsAsSafety } from "@hum/session";
import type { Pool } from "pg";

// What Hum's AI reads to draft a PM (#525; AI rules 5, 9 and 10): the pages
// of one document, and what people at the same site did with earlier drafts
// and PMs. Everything here is read by site, never by organisation.

/** The longest text one page sends. */
export const MAX_PAGE_CHARS = 20_000;
/** About 60 dense pages: what one draft sends of a long manual. */
const MAX_DOCUMENT_CHARS = 200_000;
const MAX_HISTORY = 20;

/** Words a maintenance schedule uses, in the languages a site may use. */
const MAINTENANCE =
  /mainten|service|inspect|lubric|grease|replace|clean|interval|schedul|periodic|every|hours|months|weekly|spare|manten|revis|limpi|mensual|repuest|entretien|nettoy|remplac|wartung|reinig|ersatz|monat|manuten|limpez|troca|pulizia|sostitu|onderhoud|vervang|konserwac|przegl|wymian/giu;

const header = (page: number) => `p. ${page}\n`;

/** PostgreSQL keeps no half of a character, and a cut can leave one. */
const whole = (text: string) => Buffer.from(text).toString();

/**
 * The pages one draft reads, in order: all of them when they fit, else the
 * ones that speak most of maintenance. A page is cut here, so its evidence
 * is exactly the text that was sent.
 */
export function pagesToRead(pages: readonly PmDraftPage[]): PmDraftPage[] {
  const cut = pages
    .map(({ page, text }) => ({
      page,
      text: whole(text.trim().slice(0, MAX_PAGE_CHARS - header(page).length)),
    }))
    .filter(({ text }) => text !== "");
  const size = ({ text }: PmDraftPage) => text.length;
  if (cut.reduce((sum, page) => sum + size(page), 0) <= MAX_DOCUMENT_CHARS)
    return cut;
  const score = ({ text }: PmDraftPage) => text.match(MAINTENANCE)?.length ?? 0;
  let left = MAX_DOCUMENT_CHARS;
  return cut
    .map((page) => ({ page, score: score(page) }))
    .sort((a, b) => b.score - a.score || a.page.page - b.page.page)
    .filter(({ page }) => {
      if (size(page) > left) return false;
      left -= size(page);
      return true;
    })
    .map(({ page }) => page)
    .sort((a, b) => a.page - b.page);
}

export const manualPages = (pages: readonly PmDraftPage[]) =>
  pages.map(({ page, text }) => `${header(page)}${text}`);

/**
 * The site's own corrections to earlier drafts, then its PMs for the same
 * asset or type, as one JSON text each. No people's names, and no safety
 * steps, which Hum never drafts.
 */
export async function siteHistory(
  pool: Pool,
  siteId: string,
  asset: { id: string; asset_type_id: string | null },
): Promise<string[]> {
  const corrections = await pool.query(
    `SELECT c.asset_type, c.field, c.ai_value AS drafted, c.saved_value AS corrected
      FROM (
        SELECT DISTINCT ON (f.draft_id, f.field) f.*, t.name AS asset_type,
          a.asset_type_id IS NOT DISTINCT FROM $2::uuid AS same_type
        FROM pm_ai_field f
        JOIN pm_ai_draft d ON d.id = f.draft_id AND d.state = 'approved' AND d.site_id = $1
        JOIN asset a ON a.id = d.asset_id
        LEFT JOIN asset_type t ON t.id = a.asset_type_id
        WHERE f.site_id = $1 AND f.ai_value IS NOT NULL
        ORDER BY f.draft_id, f.field, f.seq DESC) c
      WHERE c.decision IN ('edited', 'cleared')
      ORDER BY c.same_type DESC, c.created_at DESC LIMIT ${MAX_HISTORY}`,
    [siteId, asset.asset_type_id],
  );
  const pms = await pool.query<{ checklist: { title: string }[] }>(
    `SELECT t.name AS asset_type, p.title, p.mode, p.interval_days, p.lead_days,
        p.estimated_hours::float8, p.urgency, p.checklist, p.parts,
        (SELECT coalesce(jsonb_object_agg(o.outcome, o.n), '{}') FROM (
          SELECT outcome, count(*) AS n FROM pm_cycle_outcome
          WHERE pm_id = p.id GROUP BY outcome) o) AS past_cycles
      FROM pm p JOIN asset a ON a.id = p.asset_id
      LEFT JOIN asset_type t ON t.id = a.asset_type_id
      WHERE p.site_id = $1 AND p.deleted_at IS NULL
        AND (p.asset_id = $2 OR a.asset_type_id = $3::uuid)
      ORDER BY (p.asset_id = $2) DESC, p.updated_at DESC LIMIT ${MAX_HISTORY}`,
    [siteId, asset.id, asset.asset_type_id],
  );
  return [
    ...corrections.rows
      .map((row) => JSON.stringify({ kind: "correction", ...row }))
      .filter((text) => !readsAsSafety(text)),
    ...pms.rows.map(({ checklist, ...pm }) =>
      JSON.stringify({
        kind: "pm",
        ...pm,
        checklist: checklist
          .map((step) => step.title)
          .filter((title) => !readsAsSafety(title)),
      }),
    ),
  ].filter((text) => text.length <= MAX_PAGE_CHARS);
}

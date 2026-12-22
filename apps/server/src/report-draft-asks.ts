import { randomUUID } from "node:crypto";
import {
  parseReportDraftAsk,
  type ReportDraftAsk,
  type ReportDraftReply,
  type ReportEquipmentType,
  type ReportRefusal,
  reportDraftPayload,
  reportDraftReply,
  reportRecordFilters,
  SessionViewError,
} from "@hum/session";
import type { Pool } from "pg";
import type { AiGateway } from "./ai.ts";
import { pmShared } from "./pms.ts";
import { recordsHere } from "./report-builder.ts";
import { answer, withBody } from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";

const { readablePmSite } = pmShared;
const feature = "report_drafts";
const NOT_FOUND: ReportRefusal = { error: "not_found" };
const AI_OFF: ReportDraftReply = { kind: "none", reason: "ai_off" };
const UNAVAILABLE: ReportDraftReply = { kind: "none", reason: "unavailable" };

export type ReportDraftAsks = ReturnType<typeof createReportDraftAsks>;

/**
 * Drafts one chart or formula from an author's words (AI rules 1 to 3). It
 * only proposes: nothing is saved or run, and no figure is read. The author's
 * access is checked before anything is sent and again before they see a reply.
 */
export function createReportDraftAsks({
  pool,
  gateway,
  now = Date.now,
}: {
  pool: Pool;
  gateway: AiGateway;
  now?: () => number;
}) {
  /** The types of the assets at this site, and the one the chart filters by. */
  async function equipmentAt(
    site: string,
    filtered: string | null,
  ): Promise<ReportEquipmentType[]> {
    const { rows } = await pool.query<ReportEquipmentType>(
      `SELECT t.id, t.name FROM asset_type t
       JOIN site s ON s.id = $1 AND s.organisation_id = t.organisation_id
       WHERE t.id = $2::uuid OR EXISTS (
         SELECT 1 FROM asset a
         WHERE a.asset_type_id = t.id AND a.site_id = s.id
           AND a.deleted_at IS NULL)
       ORDER BY lower(t.name), t.id`,
      [site, filtered],
    );
    return rows;
  }

  return {
    async ask(
      person: string,
      site: string,
      input: ReportDraftAsk,
    ): Promise<ReportDraftReply | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const records = input.chart ? reportRecordFilters(input.chart) : [];
      if (!(await recordsHere(pool, site, records)))
        return { error: "record_not_here" };
      if (!(await gateway.ready(site, feature))) return AI_OFF;
      const found = await pool.query<{ time_zone: string; language: string }>(
        "SELECT time_zone, language FROM site WHERE id = $1 AND deleted_at IS NULL",
        [site],
      );
      const at = found.rows[0];
      if (!at) return NOT_FOUND;
      const equipment = await equipmentAt(
        site,
        records.find(({ field }) => field === "asset_type")?.id ?? null,
      );

      const sent = await gateway.send(
        site,
        feature,
        reportDraftPayload(input, { equipment, language: at.language }),
      );
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      if (!sent.sent)
        return sent.reason === "site_off" ||
          sent.reason === "feature_off" ||
          sent.reason === "site_missing"
          ? AI_OFF
          : UNAVAILABLE;
      if (sent.status < 200 || sent.status >= 300) return UNAVAILABLE;
      try {
        return reportDraftReply(input, sent.body, {
          equipment,
          clock: { time_zone: at.time_zone, now: new Date(now()) },
          newId: randomUUID,
        });
      } catch (err) {
        if (err instanceof SessionViewError) return UNAVAILABLE;
        throw err;
      }
    },
  };
}

export function mountReportDraftAskRoutes(
  gate: RouteGate,
  drafts: ReportDraftAsks,
) {
  gate.post("/api/sites/:siteId/report-drafts/ask", (c, { actor, siteId }) =>
    withBody(c, parseReportDraftAsk, async (input) =>
      answer(c, await drafts.ask(actor, siteId, input)),
    ),
  );
}

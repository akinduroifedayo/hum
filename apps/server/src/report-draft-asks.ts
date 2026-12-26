import { randomUUID } from "node:crypto";
import { recordText } from "@hum/i18n/session";
import {
  type DraftLocation,
  parseReportDraftAsk,
  type ReportDraftAsk,
  type ReportDraftReply,
  type ReportEquipmentType,
  type ReportRefusal,
  reportDraftPayload,
  reportDraftPlace,
  reportDraftReply,
  reportRecordFilters,
  SessionViewError,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { AiGateway } from "./ai.ts";
import { readSnapshot } from "./backlog.ts";
import { pmShared } from "./pms.ts";
import { answer, withBody } from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";
import { recordsHere } from "./site-records.ts";

const { readablePmSite } = pmShared;
const feature = "report_drafts";
const NOT_FOUND: ReportRefusal = { error: "not_found" };
const NOT_HERE: ReportRefusal = { error: "record_not_here" };
const AI_OFF: ReportDraftReply = { kind: "none", reason: "ai_off" };
const UNAVAILABLE: ReportDraftReply = { kind: "none", reason: "unavailable" };

export type ReportDraftAsks = ReturnType<typeof createReportDraftAsks>;

interface DraftContext {
  time_zone: string;
  language: string;
  /** The AI settings' version, so off and on again still reads as a change. */
  settings: string | null;
  equipment: ReportEquipmentType[];
  /** The location the author's words or their chart name. */
  place: DraftLocation | null;
}

/**
 * Drafts one chart or formula from an author's words (AI rules 1 to 3). It
 * only proposes: nothing is saved or run, and no figure is read. The author's
 * access, the site's AI settings, the chart's records and any location the
 * words name are checked before anything is sent and again before they see a
 * reply. Hum finds that location itself, so the provider is never sent the
 * site's locations and can't choose one.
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
    client: PoolClient,
    site: string,
    filtered: string | null,
  ): Promise<ReportEquipmentType[]> {
    const { rows } = await client.query<ReportEquipmentType>(
      `SELECT t.id, t.name FROM asset_type t
       JOIN site s ON s.id = $1 AND s.organisation_id = t.organisation_id
       WHERE t.id = $2::uuid OR EXISTS (
         SELECT 1 FROM asset a
         WHERE a.asset_type_id = t.id AND a.site_id = s.id
           AND a.deleted_at IS NULL AND a.undone_at IS NULL)
       ORDER BY lower(t.name), t.id`,
      [site, filtered],
    );
    return rows;
  }

  /** Every location at this site, with removed ones marked. */
  async function placesAt(
    client: PoolClient,
    site: string,
  ): Promise<DraftLocation[]> {
    const { rows } = await client.query<
      DraftLocation & { name_message_key: string | null }
    >(
      `SELECT id, name, name_message_key, code, parent_id,
         deleted_at IS NULL AS live
       FROM location WHERE site_id = $1 AND undone_at IS NULL ORDER BY id`,
      [site],
    );
    return rows.map(({ name_message_key, ...place }) => ({
      ...place,
      name: recordText(name_message_key, place.name),
    }));
  }

  /** What a draft rests on as it is now, or why this person can't have one. */
  const contextNow = (person: string, site: string, input: ReportDraftAsk) =>
    readSnapshot(
      pool,
      async (
        client,
      ): Promise<DraftContext | ReportDraftReply | ReportRefusal> => {
        if (!(await readablePmSite(client, person, site))) return NOT_FOUND;
        const records = input.chart ? reportRecordFilters(input.chart) : [];
        if (!(await recordsHere(client, site, records))) return NOT_HERE;
        if (!(await gateway.ready(site, feature, client))) return AI_OFF;
        const { rows } = await client.query<
          Omit<DraftContext, "equipment" | "place">
        >(
          `SELECT s.time_zone, s.language,
             (SELECT a.id::text || ':' || a.version::text FROM site_ai_setting a
              WHERE a.site_id = s.id AND a.deleted_at IS NULL) AS settings
           FROM site s WHERE s.id = $1 AND s.deleted_at IS NULL`,
          [site],
        );
        const at = rows[0];
        if (!at) return NOT_FOUND;
        const equipment = await equipmentAt(
          client,
          site,
          records.find(({ field }) => field === "asset_type")?.id ?? null,
        );
        const found = reportDraftPlace(input, {
          places: await placesAt(client, site),
          equipment,
        });
        if (found === "missing") return NOT_HERE;
        if (found === "unclear") return UNAVAILABLE;
        return { ...at, equipment, place: found.place };
      },
    );

  return {
    async ask(
      person: string,
      site: string,
      input: ReportDraftAsk,
    ): Promise<ReportDraftReply | ReportRefusal> {
      const before = await contextNow(person, site, input);
      if (!("equipment" in before)) return before;

      const sent = await gateway.send(
        site,
        feature,
        reportDraftPayload(input, before),
      );
      const current = await contextNow(person, site, input);
      if (!("equipment" in current)) return current;
      if (!sent.sent)
        return sent.reason === "site_off" ||
          sent.reason === "feature_off" ||
          sent.reason === "site_missing"
          ? AI_OFF
          : UNAVAILABLE;
      if (
        current.settings !== before.settings ||
        sent.status < 200 ||
        sent.status >= 300
      )
        return UNAVAILABLE;
      try {
        return reportDraftReply(input, sent.body, {
          equipment: current.equipment,
          place: current.place,
          clock: { time_zone: current.time_zone, now: new Date(now()) },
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

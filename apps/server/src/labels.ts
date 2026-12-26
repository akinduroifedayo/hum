import { type ActorTx, createRecord, withActor } from "@hum/db";
import { recordText, t as sessionText } from "@hum/i18n/session";
import type { LabelFonts } from "@hum/labels/pdf";
import { labelsPdf } from "@hum/labels/pdf";
import {
  type LabelError,
  type LabelKind,
  type LabelLookup,
  type LabelPrintRequest,
  type LabelRecord,
  type LabelRef,
  labelCount,
  pageCount,
} from "@hum/session";
import type { Pool } from "pg";
import { actAs, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { answerOnce, type KeyRequest } from "./key-requests.ts";

export interface LabelsService {
  /** What a scanned label is to this person; nothing about a site they can't read. */
  lookup(personId: string, ref: LabelRef): Promise<LabelLookup>;
  /**
   * The web's print, in one transaction: the person may print at the site,
   * every record is live there, the PDF is made, and the print is recorded.
   * Refuses the whole batch otherwise.
   */
  print(
    personId: string,
    siteId: string,
    request: LabelPrintRequest,
    server: string,
    call?: KeyRequest,
  ): Promise<PrintedLabels | LabelError>;
}

export interface PrintedLabels {
  pdf: Uint8Array;
  labels: number;
  pages: number;
}

export const labelHeaders = (
  request: Pick<LabelPrintRequest, "handoff">,
  { labels, pages }: PrintedLabels,
): Record<string, string> => ({
  "Content-Type": "application/pdf",
  // i18n-ignore: an HTTP header; the download keeps one file name in every language
  "Content-Disposition": `${request.handoff === "download" ? "attachment" : "inline"}; filename="hum-labels.pdf"`,
  "Cache-Control": "no-store",
  "X-Hum-Labels": String(labels),
  "X-Hum-Pages": String(pages),
});

const TABLE: Record<LabelKind, string> = {
  asset: "asset",
  location: "location",
  part: "part",
};

export function createLabelsService({
  pool,
  fonts,
}: {
  pool: Pool;
  fonts: () => Promise<LabelFonts>;
}): LabelsService {
  return {
    async lookup(personId, ref) {
      if (ref.kind === "part") {
        const found = await pool.query<{
          site_id: string | null;
          code: string;
          name: string;
        }>(
          `SELECT r.site_id::text, r.code, r.name FROM part r
           WHERE r.id = $2::uuid AND r.deleted_at IS NULL
             AND r.organisation_id = (SELECT organisation_id FROM person WHERE id = $1::uuid)`,
          [personId, ref.id],
        );
        const row = found.rows[0];
        if (!row) return { outcome: "unknown" };
        if (row.site_id !== null) {
          const visible = await pool.query(
            `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
            [personId, row.site_id],
          );
          if (
            visible.rows.length === 0 ||
            !mayDo(
              await rolesAt(pool, personId, row.site_id),
              "readSiteRecords",
            )
          )
            return { outcome: "no_access" };
          return {
            outcome: "found",
            site_id: row.site_id,
            record: {
              kind: "part",
              id: ref.id,
              name: row.name,
              code: row.code,
            },
          };
        }
        const sites = await pool.query<{ id: string }>(
          `SELECT s.id::text FROM site s WHERE ${siteVisibleTo("$1")} ORDER BY s.created_at, s.id`,
          [personId],
        );
        for (const s of sites.rows) {
          if (mayDo(await rolesAt(pool, personId, s.id), "readSiteRecords")) {
            return {
              outcome: "found",
              site_id: s.id,
              record: {
                kind: "part",
                id: ref.id,
                name: row.name,
                code: row.code,
              },
            };
          }
        }
        return { outcome: "no_access" };
      }
      const found = await pool.query<{
        site_id: string;
        code: string;
        name: string;
        name_message_key: string | null;
      }>(
        `SELECT r.site_id::text, r.code, r.name, ${ref.kind === "location" ? "r.name_message_key" : "NULL::text"} AS name_message_key FROM ${TABLE[ref.kind]} r
         JOIN site s ON s.id = r.site_id
         WHERE r.id = $2::uuid AND r.deleted_at IS NULL AND s.deleted_at IS NULL ${ref.kind === "asset" ? "AND r.undone_at IS NULL" : ""}
           AND s.organisation_id = (SELECT organisation_id FROM person WHERE id = $1::uuid)`,
        [personId, ref.id],
      );
      const row = found.rows[0];
      if (!row) return { outcome: "unknown" };
      const visible = await pool.query(
        `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [personId, row.site_id],
      );
      if (
        visible.rows.length === 0 ||
        !mayDo(await rolesAt(pool, personId, row.site_id), "readSiteRecords")
      )
        return { outcome: "no_access" };
      return {
        outcome: "found",
        site_id: row.site_id,
        record: {
          kind: ref.kind,
          id: ref.id,
          name: recordText(row.name_message_key, row.name),
          code: row.code,
        },
      };
    },

    async print(personId, siteId, request, server, call) {
      const print = async (
        tx: ActorTx,
      ): Promise<PrintedLabels | LabelError> => {
        const visible = await tx.client.query(
          `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
          [personId, siteId],
        );
        if (visible.rows.length === 0) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "printQrLabels"))
          return { error: "role_refused" } as const;

        const live = new Map<string, LabelRecord & { code: string }>();
        for (const kind of ["asset", "location", "part"] as const) {
          const ids = request.entries
            .filter((e) => e.kind === kind)
            .map((e) => e.id);
          if (ids.length === 0) continue;
          const res = await tx.client.query<{
            id: string;
            code: string;
            name: string;
          }>(
            kind === "part"
              ? `SELECT id::text, code, name FROM part
                 WHERE organisation_id = (SELECT organisation_id FROM site WHERE id = $1::uuid)
                   AND (site_id IS NULL OR site_id = $1::uuid)
                   AND id = ANY ($2::uuid[]) AND deleted_at IS NULL`
              : `SELECT id::text, code, ${kind === "location" ? "hum_location_name(location,$3)" : "name"} AS name FROM ${TABLE[kind]}
                 WHERE site_id = $1::uuid AND id = ANY ($2::uuid[]) AND deleted_at IS NULL ${kind === "asset" ? "AND undone_at IS NULL" : ""}`,
            kind === "location"
              ? [siteId, ids, sessionText("session.records.unplacedAssets")]
              : [siteId, ids],
          );
          for (const row of res.rows)
            live.set(`${kind}:${row.id}`, { kind, ...row });
        }
        const missing = request.entries
          .filter((e) => !live.has(`${e.kind}:${e.id}`))
          .map(({ kind, id }) => ({ kind, id }));
        if (missing.length > 0)
          return { error: "labels_missing", missing } as const;

        const records = request.entries.map((e) => ({
          ...(live.get(`${e.kind}:${e.id}`) as LabelRecord & { code: string }),
          copies: e.copies,
        }));
        const pdf = await labelsPdf({
          records,
          options: request.options,
          server,
          fonts: await fonts(),
        });
        const labels = labelCount(records);
        await actAs(tx, held, "printQrLabels");
        await createRecord(tx, "label_print", {
          site_id: siteId,
          handoff: request.handoff,
          size: request.options.size,
          stock: request.options.stock,
          cut_guides: request.options.cut_guides,
          label_count: labels,
          entries: JSON.stringify(
            records.map(({ kind, id, code, name, copies }) => ({
              kind,
              id,
              code,
              name,
              copies,
            })),
          ),
        });
        return { pdf, labels, pages: pageCount(request.options.size, labels) };
      };
      return withActor(pool, personId, (tx) =>
        answerOnce(
          tx,
          call,
          () => print(tx),
          (made) =>
            "error" in made
              ? null
              : {
                  status: 200,
                  headers: labelHeaders(request, made),
                  body: made.pdf,
                },
        ),
      );
    },
  };
}

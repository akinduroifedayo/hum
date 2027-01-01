import { randomUUID } from "node:crypto";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import { englishRecordText } from "@hum/i18n/session";
import {
  componentNameOn,
  type FailedComponent,
  type PickValue,
  parseStopReasons,
  type SiteStopReasonInput,
  type StopAnswers,
  type StopReasons,
  type StopReasonsError,
  savedStopReasons,
  UNKNOWN_REASON_KEY,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { assetsUnder, readCloseOutSetting } from "./close-out.ts";

type Refused = { error: "not_found" | "role_refused" };

/** What a person holds at a site whose records they read, or null. */
export async function readerAt(
  db: Pool | PoolClient,
  person: string,
  site: string,
) {
  const visible = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [person, site],
  );
  if (!visible.rowCount) return null;
  const held = await rolesAt(db, person, site);
  return mayDo(held, "readSiteRecords") ? held : null;
}

/** The site's list of why a machine stops: empty until an Admin adds to it. */
async function readStopReasons(
  db: Pool | PoolClient,
  site: string,
): Promise<StopReasons> {
  const { rows } = await db.query(
    `SELECT reasons, version FROM site_stop_reasons
     WHERE site_id = $1 AND deleted_at IS NULL`,
    [site],
  );
  if (!rows[0]) return { reasons: [], version: 0 };
  const list = parseStopReasons(rows[0]);
  if (!list) throw new Error("site_stop_reasons row does not read");
  return list;
}

/**
 * The reason as the stop keeps it, or null when the site has none by that key.
 * The words are the ones the person saw: the name now, or one this reason had
 * before, when a phone with no signal still showed it.
 */
async function reasonWords(
  tx: ActorTx,
  site: string,
  given: PickValue,
): Promise<PickValue | null> {
  if (given.key === UNKNOWN_REASON_KEY)
    return {
      key: given.key,
      text: englishRecordText("session.stopReasons.unknown"),
    };
  const { reasons } = await readStopReasons(tx.client, site);
  const now = reasons.find((reason) => reason.key === given.key);
  if (!now) return null;
  if (given.text === now.name) return given;
  const before = await tx.client.query(
    `SELECT 1 FROM audit_entry e
     WHERE e.table_name = 'site_stop_reasons' AND e.site_id = $1
       AND e.after_value -> 'reasons' @> $2::jsonb LIMIT 1`,
    [site, JSON.stringify([{ key: given.key, name: given.text }])],
  );
  return before.rowCount ? given : { key: given.key, text: now.name };
}

/** One of the machine's own parts, or a name on the site's list (#1764). */
async function componentWords(
  tx: ActorTx,
  site: string,
  asset: string,
  given: FailedComponent,
): Promise<FailedComponent | null> {
  const name = componentNameOn(given, {
    assetId: asset,
    assets:
      given.kind === "asset"
        ? await assetsUnder(tx, { asset_id: asset, site_id: site })
        : [],
    entries:
      given.kind === "entry"
        ? (await readCloseOutSetting(tx.client, site)).components
        : [],
  });
  return name === null ? null : { ...given, text: name };
}

/** The answers that were sent, in the words Hum keeps, or why one can't be. */
export async function checkedAnswers(
  tx: ActorTx,
  { site, asset }: { site: string; asset: string },
  { stop_reason, failed, component }: StopAnswers,
): Promise<
  | { answers: StopAnswers }
  | { error: "downtime_reason_invalid" | "downtime_component_invalid" }
> {
  const answers: StopAnswers = { ...(failed && { failed }) };
  if (stop_reason !== undefined) {
    answers.stop_reason =
      stop_reason && (await reasonWords(tx, site, stop_reason));
    if (stop_reason && !answers.stop_reason)
      return { error: "downtime_reason_invalid" };
  }
  if (component !== undefined) {
    answers.component =
      component && (await componentWords(tx, site, asset, component));
    if (component && !answers.component)
      return { error: "downtime_component_invalid" };
  }
  return { answers };
}

export function createStopReasonsService(pool: Pool) {
  return {
    async read(person: string, site: string): Promise<StopReasons | Refused> {
      return (await readerAt(pool, person, site))
        ? readStopReasons(pool, site)
        : { error: "not_found" };
    },

    /** An Admin saves the whole list, from the version they saw. */
    async save(
      person: string,
      site: string,
      input: { version: number; reasons: SiteStopReasonInput[] },
    ): Promise<StopReasons | StopReasonsError | Refused> {
      try {
        return await withActor(pool, person, async (tx) => {
          const held = await readerAt(tx.client, person, site);
          if (!held) return { error: "not_found" as const };
          if (!mayDo(held, "editSites"))
            return { error: "role_refused" as const };
          const { rows } = await tx.client.query<{
            id: string;
            version: number;
          }>(
            `SELECT id, version FROM site_stop_reasons
             WHERE site_id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [site],
          );
          const row = rows[0];
          if ((row?.version ?? 0) !== input.version)
            return { error: "stop_reasons_changed" as const };
          const before = await readStopReasons(tx.client, site);
          const saved = savedStopReasons(before.reasons, input.reasons, {
            by: person,
            at: new Date().toISOString(),
            newKey: () => `s-${randomUUID().slice(0, 8)}`,
          });
          if ("error" in saved) return saved;
          await actAs(tx, held, "editSites");
          const reasons = JSON.stringify(saved);
          if (row)
            await updateRecord(tx, "site_stop_reasons", row.id, { reasons });
          else
            await createRecord(tx, "site_stop_reasons", {
              site_id: site,
              reasons,
            });
          return readStopReasons(tx.client, site);
        });
      } catch (err) {
        // Two first saves at once: the second starts again from the first.
        if (
          err instanceof pg.DatabaseError &&
          err.constraint === "site_stop_reasons_once"
        )
          return { error: "stop_reasons_changed" };
        throw err;
      }
    },
  };
}

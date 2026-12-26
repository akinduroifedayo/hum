import type { ActorTx } from "@hum/db";
import {
  type AgentProposalReading,
  type AssetState,
  type MeterFlag,
  recentConfirmed,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { StoredValues } from "./agent-fields.ts";
import { type Meter, readMeterHistory } from "./meter-history.ts";
import { type ReadingAuthor, recordMeterReading } from "./meters.ts";
import { lockMeterForPms, lockPmOrdersOnMeter } from "./pms.ts";

/**
 * A meter reading an agent or integration sends (#1472): what its proposal
 * holds, what a person sees before they confirm it, and the write. Every
 * check and what the reading causes are `recordMeterReading`'s, as for a
 * person's.
 */

type Db = Pool | PoolClient;

export interface ProposedReading {
  meter_id: string;
  value: number;
  recorded_at: Date;
}

export type SavedReading = { id: string; flag: MeterFlag | null };

/** A reading as its proposal stores it. */
export function readingValues(r: ProposedReading) {
  return {
    meter_id: r.meter_id,
    value: r.value,
    recorded_at: r.recorded_at.toISOString(),
  };
}

export function readingOf(values: StoredValues): ProposedReading {
  return {
    meter_id: String(values.meter_id),
    value: Number(values.value),
    recorded_at: new Date(String(values.recorded_at)),
  };
}

/** Records it as `tx.actor`, or as `author` when `tx.actor` confirms that program's proposal. */
export function recordReading(
  tx: ActorTx,
  siteId: string,
  id: string,
  reading: ProposedReading,
  now: Date,
  author?: ReadingAuthor,
) {
  return recordMeterReading(
    tx,
    siteId,
    {
      kind: "record",
      id,
      ...reading,
      work_order_id: null,
      // i18n-ignore: a reading source code; screens show it through a catalog lookup
      source: "api",
    },
    false,
    undefined,
    now,
    author,
  );
}

export interface ReadingContext {
  asset: { id: string; code: string; state: AssetState };
  meter: AgentProposalReading["meter"];
  last: AgentProposalReading["last"];
  /** The latest change that could alter the flag check: a confirm of a view that missed it is refused. */
  seen: Record<string, number>;
}

/** The meter a reading is for, and the confirmed readings it is checked against. */
export async function readingContext(
  db: Db,
  { meter_id, recorded_at }: ProposedReading,
): Promise<ReadingContext | null> {
  const { rows } = await db.query<
    Meter & { sync_seq: string; code: string; state: AssetState }
  >(
    `SELECT m.id, m.site_id, m.asset_id, m.name, m.unit, m.kind, m.flag_multiple,
       m.created_at, m.sync_seq, a.code, a.state
     FROM meter m JOIN asset a ON a.id = m.asset_id
     WHERE m.id = $1 AND m.deleted_at IS NULL`,
    [meter_id],
  );
  const meter = rows[0];
  if (!meter) return null;
  const history = await readMeterHistory(db, meter, recorded_at);
  const last = history.last_confirmed;
  // A later reading never changes this one's check, so a busy meter can still be confirmed.
  const before = history.confirmed.filter((p) => new Date(p.at) <= recorded_at);
  const latest = [...before, ...history.decisions].reduce(
    (seq, r) => Math.max(seq, Number(r.sync_seq)),
    Number(meter.sync_seq),
  );
  return {
    asset: { id: meter.asset_id, code: meter.code, state: meter.state },
    meter: {
      id: meter.id,
      name: meter.name,
      kind: meter.kind,
      unit: meter.unit,
      flag_multiple: meter.flag_multiple,
      recent_confirmed: recentConfirmed(history.confirmed, recorded_at).map(
        (p) => ({
          id: p.id,
          value: p.value,
          at: new Date(p.at).toISOString(),
          adjustment: p.adjustment,
          reset: p.reset,
        }),
      ),
    },
    last: last && { value: last.value, at: new Date(last.at).toISOString() },
    seen: { history: latest },
  };
}

/** The same, after the locks the write takes, so what is checked is what is saved. */
export async function lockedReadingContext(
  tx: ActorTx,
  siteId: string,
  reading: ProposedReading,
): Promise<ReadingContext | null> {
  await lockPmOrdersOnMeter(tx, siteId, reading.meter_id);
  await lockMeterForPms(tx, siteId, reading.meter_id, () =>
    tx.client.query(
      "SELECT 1 FROM meter WHERE id = $1 AND site_id = $2 FOR NO KEY UPDATE",
      [reading.meter_id, siteId],
    ),
  );
  return readingContext(tx.client, reading);
}

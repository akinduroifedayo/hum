import {
  type FoldDecision,
  type FoldReading,
  foldMeterHistory,
  isLateReason,
  type LateReason,
  type Meter,
  type MeterFlag,
  type MeterHistory,
  type MeterPmPlan,
  type MeterReading,
  type MeterSummary,
  meterActions,
  meterCheck,
  type NoForecast,
  numberInput,
  pmShownState,
  type ReadingDecision,
  type ReadingSource,
  readPmRow,
  recentConfirmed,
  type Session,
  storedStatus,
} from "@hum/session";
import type { Json } from "@hum/sync";
import type { DeviceStore, LocalRecord, SyncState } from "@hum/sync/device";

const FLAGS: readonly MeterFlag[] = ["lower", "hours_per_day", "high_use"];
const SOURCES: readonly ReadingSource[] = [
  "typed",
  "scanned",
  "route_checkpoint",
  "sensor",
  "api",
];
const DECISIONS: readonly ReadingDecision["kind"][] = [
  "confirm",
  "release",
  "void",
  "rollover",
  "replacement",
];

export interface PhoneReading extends MeterReading {
  /** A reading this phone made that Hum hasn't sent back yet. */
  local: boolean;
  sync: SyncState;
}

export interface MeterView {
  meter: Meter;
  history: Omit<MeterHistory, "readings"> & { readings: PhoneReading[] };
  summary: MeterSummary;
  average: number | null;
  noForecast: NoForecast | null;
  /** Readings still on this phone. */
  queued: number;
}

export interface Me {
  id: string;
  name: string;
}

const text = (value: Json | undefined) =>
  typeof value === "string" ? value : null;
const num = (value: Json | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const seq = (value: Json | undefined) =>
  typeof value === "number" || typeof value === "string" ? String(value) : null;
const flagOf = (value: Json | undefined) =>
  FLAGS.find((f) => f === value) ?? null;
const bySeq = (a: { sync_seq: string }, b: { sync_seq: string }) =>
  Number(BigInt(a.sync_seq) - BigInt(b.sync_seq));
const byTime = (
  a: { recorded_at: string; sync_seq?: string },
  b: { recorded_at: string; sync_seq?: string },
) =>
  Date.parse(a.recorded_at) - Date.parse(b.recorded_at) ||
  (a.sync_seq && b.sync_seq
    ? bySeq({ sync_seq: a.sync_seq }, { sync_seq: b.sync_seq })
    : 0);

function meterOf(record: LocalRecord): Meter | null {
  const { data } = record;
  const kind =
    data.kind === "hours" || data.kind === "counter" ? data.kind : null;
  const name = text(data.name);
  const unit = text(data.unit);
  const asset = text(data.asset_id);
  const multiple = num(data.flag_multiple);
  const created = text(data.created_at);
  if (data.deleted_at || !kind || name === null || unit === null || !asset)
    return null;
  if (multiple === null || created === null) return null;
  return {
    id: record.id,
    asset_id: asset,
    name,
    kind,
    unit,
    flag_multiple: multiple,
    created_at: created,
  };
}

function namesAt(store: DeviceStore, siteId: string) {
  const names = new Map<string, string>();
  for (const table of ["site_member", "site_guest"])
    for (const { site_id, data } of store.records(table)) {
      const id = text(data.person_id);
      const name = text(data.person_name);
      if (site_id === siteId && id && name !== null) names.set(id, name);
    }
  return names;
}

function lateReasonsAt(store: DeviceStore, siteId: string) {
  const latest = new Map<string, { sync_seq: string; reason: LateReason }>();
  for (const { site_id, data } of store.records("sync_conflict")) {
    const id = text(data.record_id);
    const at = seq(data.sync_seq);
    if (
      site_id !== siteId ||
      data.table_name !== "meter_reading" ||
      data.route !== "review_queue" ||
      data.deleted_at ||
      !id ||
      !at ||
      !isLateReason(data.late_reason)
    )
      continue;
    const known = latest.get(id);
    if (!known || bySeq(known, { sync_seq: at }) < 0)
      latest.set(id, { sync_seq: at, reason: data.late_reason });
  }
  return new Map([...latest].map(([id, { reason }]) => [id, reason]));
}

type StoredReading = FoldReading<string> & {
  source: ReadingSource;
  actor_name: string;
  late_reason: LateReason | null;
  sync: SyncState;
};
type StoredDecision = FoldDecision<string> & {
  reason: string | null;
  actor_name: string;
  created_at: string;
};

interface LocalReading {
  id: string;
  value: number;
  source: ReadingSource;
  recorded_at: string;
  sync: SyncState;
}

export function metersOf(
  store: DeviceStore,
  siteId: string,
  /** One asset, or several at once so a list reads the store one time. */
  assetId: string | ReadonlySet<string>,
  me: Me,
  at: Date = new Date(),
): MeterView[] {
  const wanted = typeof assetId === "string" ? new Set([assetId]) : assetId;
  const meters = store
    .records("meter")
    .filter((r) => r.site_id === siteId)
    .map(meterOf)
    .filter((m): m is Meter => m !== null && wanted.has(m.asset_id));
  if (!meters.length) return [];
  const metersById = new Map(meters.map((m) => [m.id, m]));
  const pmPlans = new Map<string, MeterPmPlan[]>();
  for (const record of store.confirmedRecords("pm")) {
    if (record.site_id !== siteId || record.data.deleted_at != null) continue;
    const meterId = text(record.data.meter_id);
    const meter = meterId ? metersById.get(meterId) : undefined;
    if (!meter || meter.asset_id !== record.data.asset_id) continue;
    const pm = readPmRow({
      ...record.data,
      id: record.id,
      site_id: record.site_id,
      version: record.version,
      asset_state: store.record("asset", meter.asset_id)?.data.state,
    });
    if (!pm || pm.meter_interval == null) continue;
    const plans = pmPlans.get(meter.id) ?? [];
    plans.push({
      id: pm.id,
      code: pm.code,
      title: pm.title,
      mode: pm.mode,
      meter_interval: pm.meter_interval,
      next_due_reading: pm.next_due_reading ?? null,
      next_due_on: pm.next_due_on,
      state: pmShownState(pm.switched_off, pm.asset_state ?? "in_service"),
    });
    pmPlans.set(meter.id, plans);
  }
  const names = namesAt(store, siteId);
  const late = lateReasonsAt(store, siteId);
  const nameOf = (id: Json | undefined) => names.get(text(id) ?? "") ?? "";

  const stored = new Map<string, StoredReading[]>();
  const local = new Map<string, LocalReading[]>();
  for (const { record, sync, refusal } of store.recordsWithSync(
    "meter_reading",
  )) {
    const { data } = record;
    const meterId = text(data.meter_id);
    const value = num(data.value);
    const recordedAt = text(data.recorded_at);
    const source = SOURCES.find(
      (s) => s === (data.stored_source ?? data.source),
    );
    if (
      record.site_id !== siteId ||
      !meterId ||
      !metersById.has(meterId) ||
      value === null ||
      !recordedAt ||
      !source
    )
      continue;
    const syncSeq = seq(data.sync_seq);
    if (syncSeq === null) {
      if (refusal) continue;
      const list = local.get(meterId) ?? [];
      list.push({
        id: record.id,
        value,
        source,
        recorded_at: recordedAt,
        sync,
      });
      local.set(meterId, list);
      continue;
    }
    const flag = flagOf(data.flag);
    const list = stored.get(meterId) ?? [];
    list.push({
      sync_seq: syncSeq,
      id: record.id,
      value,
      recorded_at: recordedAt,
      flag,
      flag_multiple: num(data.flag_multiple),
      flag_rate: num(data.flag_rate),
      status: storedStatus({ held: data.held === true, flag }),
      source,
      actor_name: nameOf(data.created_by) || (text(data.program_name) ?? ""),
      late_reason: late.get(record.id) ?? null,
      sync,
    });
    stored.set(meterId, list);
  }

  const decisions = new Map<string, StoredDecision[]>();
  for (const { site_id, id, data } of store.records("meter_decision")) {
    const meterId = text(data.meter_id);
    const syncSeq = seq(data.sync_seq);
    const kind = DECISIONS.find((k) => k === data.kind);
    const effective = text(data.effective_at);
    if (
      site_id !== siteId ||
      !meterId ||
      !metersById.has(meterId) ||
      !syncSeq ||
      !kind ||
      !effective
    )
      continue;
    const list = decisions.get(meterId) ?? [];
    list.push({
      sync_seq: syncSeq,
      id,
      kind,
      reading_id: text(data.reading_id),
      effective_at: effective,
      old_final: num(data.old_final),
      new_start: num(data.new_start),
      flag: flagOf(data.flag),
      flag_multiple: num(data.flag_multiple),
      flag_rate: num(data.flag_rate),
      reason: text(data.reason),
      actor_name: nameOf(data.created_by),
      created_at: text(data.created_at) ?? effective,
    });
    decisions.set(meterId, list);
  }

  return meters.map((meter) => {
    const readings = (stored.get(meter.id) ?? []).sort(byTime);
    const made = (decisions.get(meter.id) ?? []).sort(bySeq);
    const fold = foldMeterHistory<string, StoredReading, StoredDecision>(
      readings,
      made,
      at,
    );
    const kept: PhoneReading[] = fold.readings.map((r) => ({
      id: r.id,
      value: r.value,
      source: r.source,
      recorded_at: r.recorded_at,
      actor_name: r.actor_name,
      flag: r.flag,
      flag_multiple: r.flag ? (r.flag_multiple ?? meter.flag_multiple) : null,
      flag_rate: r.flag_rate,
      status: r.status,
      late_reason: r.late_reason,
      sync_seq: r.sync_seq,
      local: false,
      sync: r.sync,
    }));
    const waiting: PhoneReading[] = (local.get(meter.id) ?? []).map((r) => {
      const check = meterCheck(meter, fold.confirmed, r.value, r.recorded_at);
      return {
        ...r,
        actor_name: me.name,
        flag: check?.flag ?? null,
        flag_multiple: check?.flag === "high_use" ? meter.flag_multiple : null,
        flag_rate: check?.rate ?? null,
        status: check ? "flagged" : "confirmed",
        late_reason: null,
        local: true,
      };
    });
    const history = {
      meter,
      pm_plans: (pmPlans.get(meter.id) ?? []).sort((a, b) =>
        a.title.localeCompare(b.title),
      ),
      readings: [...kept, ...waiting].sort(byTime),
      decisions: made.map(
        ({ flag: _f, flag_multiple: _m, flag_rate: _r, ...d }) => d,
      ),
      confirmed: fold.confirmed,
      last_confirmed: fold.last_confirmed,
    };
    return {
      meter,
      history,
      summary: {
        ...meter,
        last_confirmed: fold.last_confirmed,
        recent_confirmed: recentConfirmed(fold.confirmed, at),
        flagged: kept.filter((r) => r.status === "flagged").length,
        has_readings: history.readings.length > 0,
      },
      average: fold.average_per_day,
      noForecast: fold.no_forecast,
      queued: waiting.length,
    };
  });
}

export interface ReadingEntry {
  meter_id: string;
  value: number;
}

export function recordReadings(
  store: DeviceStore,
  siteId: string,
  entries: readonly ReadingEntry[],
  source: "typed" | "scanned",
  at: Date = new Date(),
): string[] {
  const recordedAt = at.toISOString();
  return entries.map(
    ({ meter_id, value }) =>
      store.create("meter_reading", siteId, {
        meter_id,
        value,
        source,
        recorded_at: recordedAt,
      }).record_id,
  );
}

export function readingDraft(
  meters: readonly Pick<Meter, "id">[],
  typed: Readonly<Record<string, string>>,
) {
  const entries: ReadingEntry[] = [];
  const bad: string[] = [];
  for (const { id } of meters) {
    const raw = typed[id] ?? "";
    if (!raw.trim()) continue;
    const value = numberInput(raw);
    if (value === null) bad.push(id);
    else entries.push({ meter_id: id, value });
  }
  return {
    entries,
    bad,
    filled: entries.length + bad.length,
    ready: entries.length > 0 && bad.length === 0,
  };
}

export type CheckNote = "actions" | "offline" | "roles" | "none";

export function phoneMeterActions(
  session: Session,
  online: boolean,
  retired: boolean,
) {
  const actions = meterActions(session, online, retired);
  const record = meterActions(session, true, retired).record;
  const checkNote: CheckNote = actions.manage
    ? "actions"
    : retired
      ? "none"
      : actions.mayCheck
        ? "offline"
        : "roles";
  return { ...actions, record, checkNote };
}

export type PhoneMeterActions = ReturnType<typeof phoneMeterActions>;

export function readingRowActions(
  actions: PhoneMeterActions,
  reading: PhoneReading,
) {
  const onHum = actions.read && !reading.local && reading.status !== "void";
  return {
    showActivity: onHum,
    void: onHum && actions.manage && reading.status !== "held",
    check: onHum && actions.manage && reading.status === "flagged",
  };
}

export function toCheck(view: MeterView) {
  return view.history.readings.filter(
    (r) => !r.local && r.status === "flagged",
  );
}

export function newestFirst<R extends MeterReading>(readings: readonly R[]) {
  return [...readings].reverse();
}

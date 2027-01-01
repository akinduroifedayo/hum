import {
  isKnownMachineUnit,
  MACHINE_LIVE_MS,
  MACHINE_PERIODS_MAX,
  MACHINE_REPLAY_MS,
  MACHINE_TEXT_MAX,
  type MachineMapping,
  type MachinePeriodSays,
  type MachineReading,
  type MachineReason,
  type MachineResult,
  type MachineSent,
  machinePeriodSays,
} from "@hum/session";

/**
 * Reads one event a gateway sent (#1735). Pure, and the only interpreter: a
 * test and a live event both go through it. It never converts a unit, and
 * doubt is held, never taken as a good reading.
 */

const EVENT_ID_MAX = 200;
const VALUE_MAX = 500;
/** How far ahead a gateway's clock may run. */
export const AHEAD_MS = MACHINE_LIVE_MS;
const EARLIEST = Date.UTC(2000, 0, 1);

const FIELDS = new Set([
  "event_id",
  "signal",
  "observed_at",
  "value",
  "unit",
  "quality",
]);

/** PostgreSQL can't store a NUL or half of a surrogate pair. */
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" &&
  value.length <= max &&
  !/[\0\p{Surrogate}]/u.test(value);
const name = (value: unknown, max: number): value is string =>
  text(value, max) && value !== "" && value.trim() === value;

/**
 * The event as it is kept and compared: a missing field is null. `sent` is
 * null when it can't be kept at all: no usable ID or signal, or a field Hum
 * doesn't know, which it would otherwise drop without a word.
 */
export function readSent(
  raw: unknown,
):
  | { eventId: string; sent: MachineSent }
  | { eventId: string | null; sent: null } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return { eventId: null, sent: null };
  const {
    event_id,
    signal,
    observed_at = null,
    value = null,
    unit = null,
    quality = null,
  } = raw as Record<string, unknown>;
  const eventId = name(event_id, EVENT_ID_MAX) ? event_id : null;
  const optional = (given: unknown): given is string | null =>
    given === null || text(given, MACHINE_TEXT_MAX);
  if (
    eventId === null ||
    !Object.keys(raw).every((field) => FIELDS.has(field)) ||
    !name(signal, MACHINE_TEXT_MAX) ||
    !optional(observed_at) ||
    !optional(unit) ||
    !optional(quality) ||
    !(
      value === null ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value)) ||
      text(value, VALUE_MAX)
    )
  )
    return { eventId, sent: null };
  return { eventId, sent: { signal, observed_at, value, unit, quality } };
}

const TIME =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/;

/** When it happened: a full date and time with its offset, or null. */
export function timeOf(given: string | null): Date | null {
  const parts = given === null ? null : TIME.exec(given);
  if (!parts || given === null) return null;
  const [year, month, day] = parts.slice(1, 4).map(Number);
  // A day the month doesn't have would roll into the next one.
  const date = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day));
  if (date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day)
    return null;
  const at = new Date(given);
  return at.getTime() >= EARLIEST ? at : null;
}

export interface SentPeriod {
  from: Date;
  until: Date;
  says: MachinePeriodSays;
}

/** A heartbeat's body, or null when it isn't one. A period Hum can't read is null, so its sender hears of it. */
export function readHeartbeat(raw: unknown): {
  sentAt: Date;
  periods: { periodId: string | null; period: SentPeriod | null }[];
} | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return null;
  const { sent_at, periods = [], ...rest } = raw as Record<string, unknown>;
  const sentAt = typeof sent_at === "string" ? timeOf(sent_at) : null;
  if (
    !sentAt ||
    !Array.isArray(periods) ||
    periods.length > MACHINE_PERIODS_MAX ||
    Object.keys(rest).length > 0
  )
    return null;
  return { sentAt, periods: periods.map(readPeriod) };
}

function readPeriod(raw: unknown): {
  periodId: string | null;
  period: SentPeriod | null;
} {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return { periodId: null, period: null };
  const { period_id, from, until, says, ...rest } = raw as Record<
    string,
    unknown
  >;
  const periodId = name(period_id, EVENT_ID_MAX) ? period_id : null;
  const time = (given: unknown) =>
    typeof given === "string" ? timeOf(given) : null;
  const [start, end] = [time(from), time(until)];
  const word = machinePeriodSays.find((one) => one === says);
  return {
    periodId,
    period:
      periodId !== null &&
      start &&
      end &&
      start < end &&
      word &&
      Object.keys(rest).length === 0
        ? { from: start, until: end, says: word }
        : null,
  };
}

type Read =
  | { reading: MachineReading }
  | { rejected: "value_invalid" | "value_not_set_up" };

function readValue({ value }: MachineSent, as: MachineMapping): Read {
  if (as.meaning === "state" || as.meaning === "fault") {
    if (value === null) return { rejected: "value_invalid" };
    const word = as.words.find((w) => w.value === String(value));
    if (!word) return { rejected: "value_not_set_up" };
    return {
      reading:
        "means" in word
          ? { kind: "state", state: word.means }
          : { kind: "fault", code: word.value, text: word.text },
    };
  }
  if (typeof value !== "number" || (as.meaning !== "condition" && value < 0))
    return { rejected: "value_invalid" };
  return { reading: { kind: "number", value, unit: as.unit ?? "" } };
}

/** Wrong comes back as rejected, in doubt as held, right as null. */
function unitProblem(
  sent: MachineSent,
  as: MachineMapping,
): "unit_wrong" | "unit_missing" | "unit_uncertain" | null {
  const unit = sent.unit?.trim() || null;
  if (as.unit === null) return unit === null ? null : "unit_wrong";
  if (unit === null) return "unit_missing";
  if (unit === as.unit) return null;
  return isKnownMachineUnit(unit) ? "unit_wrong" : "unit_uncertain";
}

function qualityProblem({ quality }: MachineSent) {
  if (quality === "good") return null;
  if (!quality?.trim()) return "quality_missing" as const;
  return quality === "bad"
    ? ("quality_bad" as const)
    : ("quality_uncertain" as const);
}

export interface Interpreted {
  result: MachineResult;
  reason: MachineReason | null;
  /** Null when it was rejected, or its unit is in doubt. A held one is not a good reading. */
  reading: MachineReading | null;
  observedAt: Date | null;
}

/**
 * `mapping` is null for a signal nobody set up. `inForce` is false when no
 * approved one is known to have been in force when it happened (#1737).
 * Everything wrong is looked for before anything in doubt.
 */
export function interpret(
  sent: MachineSent,
  mapping: MachineMapping | null,
  {
    receivedAt,
    assetInUse,
    inForce = true,
  }: { receivedAt: Date; assetInUse: boolean; inForce?: boolean },
): Interpreted {
  const observedAt = timeOf(sent.observed_at);
  const rejected = (reason: MachineReason): Interpreted => ({
    result: "rejected",
    reason,
    reading: null,
    observedAt,
  });
  if (!mapping) return rejected("unknown_signal");
  if (!assetInUse) return rejected("asset_unavailable");
  if (!observedAt) return rejected("time_invalid");
  if (observedAt.getTime() > receivedAt.getTime() + AHEAD_MS)
    return rejected("time_ahead");
  if (observedAt.getTime() < receivedAt.getTime() - MACHINE_REPLAY_MS)
    return rejected("time_too_old");
  // Not read at all: what it meant then is what isn't known.
  if (!inForce)
    return {
      result: "held",
      reason: "mapping_not_in_force",
      reading: null,
      observedAt,
    };
  const unit = unitProblem(sent, mapping);
  if (unit === "unit_wrong") return rejected(unit);
  const read = readValue(sent, mapping);
  if ("rejected" in read) return rejected(read.rejected);
  if (unit) return { result: "held", reason: unit, reading: null, observedAt };
  const quality = qualityProblem(sent);
  return {
    result: quality ? "held" : "accepted",
    reason: quality,
    reading: read.reading,
    observedAt,
  };
}

/** What a saved event was read as, from what is kept of it: null where it said nothing Hum could read. */
export function readingOf(
  result: MachineResult,
  reason: MachineReason | null,
  sent: MachineSent,
  mapping: MachineMapping | null,
): MachineReading | null {
  if (!mapping || result === "rejected") return null;
  if (reason === "unit_missing" || reason === "unit_uncertain") return null;
  const read = readValue(sent, mapping);
  return "reading" in read ? read.reading : null;
}

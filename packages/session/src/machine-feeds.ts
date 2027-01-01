import { t } from "@hum/i18n/session";

/**
 * Machine feeds (#1735): what a site Admin sets up for one integration to send
 * from machines, and what Hum makes of each event. The server judges an event
 * (`apps/server/src/machine-mapping.ts`); this file has the shapes both sides
 * read, and the rules a form and the server share.
 */

export const machineMeanings = [
  "state",
  "fault",
  "hours",
  "cycles",
  "condition",
] as const;
export type MachineMeaning = (typeof machineMeanings)[number];

export type MachineState = "running" | "stopped";

/** What one value of a state or a fault means. */
export type MachineWord =
  | { value: string; means: MachineState }
  | { value: string; text: string };

/** The units a signal can be set up in, by what it means. An event's own is compared letter for letter. */
export const machineUnits = {
  state: [],
  fault: [],
  hours: ["hr", "min"],
  cycles: ["starts", "cycles", "strokes", "parts", "revolutions"],
  condition: [
    "°C",
    "°F",
    "mm/s",
    "in/s",
    "bar",
    "kPa",
    "psi",
    "A",
    "V",
    "kW",
    "rpm",
    "%",
    "L/min",
    "gpm",
  ],
} as const satisfies Record<MachineMeaning, readonly string[]>;

const KNOWN_UNITS: ReadonlySet<string> = new Set(
  Object.values(machineUnits).flat(),
);
/** Whether Hum knows what `unit` is. One it doesn't is uncertain, not wrong. */
export const isKnownMachineUnit = (unit: string): boolean =>
  KNOWN_UNITS.has(unit);

export const MACHINE_TEXT_MAX = 120;
export const MACHINE_WORDS_MAX = 100;
/** The most events one delivery holds. */
export const MACHINE_BATCH_MAX = 100;

/**
 * How far back late data is taken (#1737): an event, or a sender's word that it
 * has sent everything, from longer ago than this repairs no history. A week
 * covers an outage over a long weekend.
 */
export const MACHINE_REPLAY_DAYS = 7;
export const MACHINE_REPLAY_MS = MACHINE_REPLAY_DAYS * 86_400_000;
/**
 * How soon after it happened an event must arrive to be live. It is also how
 * far ahead a sender's clock may run, since one may be as far behind.
 */
export const MACHINE_LIVE_MS = 5 * 60_000;
/** The longest window one coverage read answers. */
export const MACHINE_COVERAGE_MAX_MS = 31 * 86_400_000;
/** The longest time between heartbeats an Admin can set, and the shortest. */
export const MACHINE_HEARTBEAT_MIN = 10;
export const MACHINE_HEARTBEAT_MAX = 86_400;
/** The most periods one heartbeat holds. */
export const MACHINE_PERIODS_MAX = 100;

/** What one signal means: everything a new version of it can change. */
export interface MachineMapping {
  asset_id: string;
  meaning: MachineMeaning;
  /** What a condition measures, such as a bearing's temperature. */
  measures: string | null;
  unit: string | null;
  words: MachineWord[];
}

export type MachineField =
  | "name"
  | "sender"
  | "asset"
  | "meaning"
  | "measures"
  | "unit"
  | "words";
export type MachineFieldProblem = "blank" | "too_long" | "unknown" | "repeated";
export type MachineInvalid = {
  field: MachineField;
  problem: MachineFieldProblem;
};

const textProblem = (text: string): MachineFieldProblem | null =>
  text.trim() === ""
    ? "blank"
    : text.trim().length > MACHINE_TEXT_MAX
      ? "too_long"
      : null;

export function machineNameProblem(name: string): MachineInvalid | null {
  const problem = textProblem(name);
  return problem && { field: "name", problem };
}

/** The mapping as it is saved, with nothing kept that its meaning doesn't use. */
export function tidyMapping(given: MachineMapping): MachineMapping {
  const { asset_id, meaning } = given;
  return {
    asset_id,
    meaning,
    measures: meaning === "condition" ? (given.measures ?? "").trim() : null,
    unit: meaning === "state" || meaning === "fault" ? null : given.unit,
    words:
      meaning === "state"
        ? given.words.flatMap((word) =>
            "means" in word
              ? [{ value: word.value.trim(), means: word.means }]
              : [],
          )
        : meaning === "fault"
          ? given.words.flatMap((word) =>
              "text" in word
                ? [{ value: word.value.trim(), text: word.text.trim() }]
                : [],
            )
          : [],
  };
}

/** The first thing wrong with a tidied mapping, in the form's order. */
export function mappingProblem(mapping: MachineMapping): MachineInvalid | null {
  const { meaning, measures, unit, words } = mapping;
  if (!mapping.asset_id) return { field: "asset", problem: "blank" };
  if (!machineMeanings.includes(meaning))
    return { field: "meaning", problem: "unknown" };
  if (meaning === "condition") {
    const problem = textProblem(measures ?? "");
    if (problem) return { field: "measures", problem };
  }
  if (meaning === "state" || meaning === "fault") {
    if (words.length === 0) return { field: "words", problem: "blank" };
    if (words.length > MACHINE_WORDS_MAX)
      return { field: "words", problem: "too_long" };
    for (const word of words) {
      const problem =
        textProblem(word.value) ??
        ("text" in word ? textProblem(word.text) : null);
      if (problem) return { field: "words", problem };
    }
    if (new Set(words.map((word) => word.value)).size < words.length)
      return { field: "words", problem: "repeated" };
    return null;
  }
  if (!unit) return { field: "unit", problem: "blank" };
  return (machineUnits[meaning] as readonly string[]).includes(unit)
    ? null
    : { field: "unit", problem: "unknown" };
}

/** Saved under its ID with one of these. */
export const machineResults = ["accepted", "held", "rejected"] as const;
export type MachineResult = (typeof machineResults)[number];
export const isMachineResult = (value: unknown): value is MachineResult =>
  machineResults.some((result) => result === value);

export type MachineHeldReason =
  | "quality_missing"
  | "quality_uncertain"
  | "quality_bad"
  | "unit_missing"
  | "unit_uncertain";
export type MachineRejectedReason =
  | "unknown_signal"
  | "asset_unavailable"
  | "time_invalid"
  | "time_ahead"
  | "value_invalid"
  | "value_not_set_up"
  | "unit_wrong";
export type MachineReason = MachineHeldReason | MachineRejectedReason;
/** Why nothing was saved, so the event's ID is still free or keeps what it had. */
export type MachineRefusedReason =
  | "event_invalid"
  | "event_id_reused"
  | "signal_not_approved";

/** Why an event is no evidence of anything, though its sender may be told it was accepted (#1737). */
export type MachineNotEligibleReason =
  /** No approved mapping is known to have been in force when it happened. */
  | "mapping_not_in_force"
  /** It happened longer ago than `MACHINE_REPLAY_MS` when it came. */
  | "time_too_old";
export type MachineEvidenceReason = MachineReason | MachineNotEligibleReason;

/**
 * Whether a valid event was the signal's newest and recent when it came. Only
 * a `live` one may ever start an action. A `late` one is history.
 */
export type MachineArrival = "live" | "late";

/**
 * What evidence an event is, read with the mapping that was approved when it
 * happened. Only `live` and `late` are valid. It is apart from `result`, which
 * reads it with the setup of when it came: an `accepted` event can be
 * `not_eligible`, and a `rejected` one `late`. `unrecorded` was accepted before
 * Hum kept this, so it is never live. `test` never reaches a machine's records.
 */
export type MachineEvidence =
  | MachineArrival
  | "unrecorded"
  | "held"
  | "rejected"
  | "not_eligible"
  | "test";

/** An event as it came, but for its ID. */
export interface MachineSent {
  signal: string;
  observed_at: string | null;
  value: string | number | boolean | null;
  unit: string | null;
  quality: string | null;
}

/** What a value was read as. */
export type MachineReading =
  | { kind: "state"; state: MachineState }
  | { kind: "fault"; code: string; text: string }
  | { kind: "number"; value: number; unit: string };

/** One answer for each event of a delivery, in its order. */
export interface MachineReceipt {
  /** Null when the event had no usable ID. */
  event_id: string | null;
  result: MachineResult | "refused";
  reason: MachineReason | MachineRefusedReason | null;
  message: string | null;
  /** When Hum first saved it. Null when nothing is saved. */
  received_at: string | null;
  /** The signal's mapping it was read with. */
  mapping: number | null;
  /** This ID and payload were already saved, so nothing was saved again. */
  repeated: boolean;
  /** What evidence it is. Null when it was refused, so nothing is saved. */
  evidence: MachineEvidence | null;
  evidence_reason: MachineEvidenceReason | null;
  evidence_message: string | null;
  /** The mapping that was approved when it happened. Null when none is known. */
  evidence_mapping: number | null;
}
export interface MachineReceipts {
  receipts: MachineReceipt[];
}

export type MachineFeedState = "testing" | "on" | "off" | "restored";

export interface MachineSignalView extends MachineMapping {
  id: string;
  name: string;
  asset_code: string;
  asset_name: string;
  mapping: number;
  /** Its current mapping is the one an Admin turned on. */
  approved: boolean;
  last_good: { reading: MachineReading; observed_at: string } | null;
}

export interface MachineFeedView {
  id: string;
  name: string;
  version: number;
  state: MachineFeedState;
  state_since: string;
  state_by: string | null;
  sender: {
    id: string;
    name: string;
    /** The last four characters of each key it holds. */
    keys: string[];
    /** Why nothing it sends can arrive, whatever the feed says. */
    problem: "no_key" | "no_access" | "read_only" | null;
  };
  signals: MachineSignalView[];
}

/** How a mapping stood when an event was read. */
export interface MachineReadWith extends MachineMapping {
  number: number;
  created_at: string;
}

export interface MachineEventView {
  id: string;
  event_id: string;
  sent: MachineSent;
  observed_at: string | null;
  received_at: string;
  result: MachineResult;
  reason: MachineReason | null;
  read_with: MachineReadWith | null;
  asset: { id: string; code: string; name: string } | null;
  reading: MachineReading | null;
  evidence: Exclude<MachineEvidence, "test">;
  evidence_reason: MachineEvidenceReason | null;
  /**
   * As it was read with the mapping approved when it happened, which is what
   * counts. Null when none is known. `read_with` and `reading` above say what
   * its sender was answered.
   */
  original: {
    read_with: MachineReadWith;
    asset: { id: string; code: string; name: string };
    reading: MachineReading | null;
  } | null;
  /** Deliveries of it, the first included. */
  times_sent: number;
  /** Deliveries of other values under its ID, none of them saved. */
  conflicts: number;
}
export interface MachineFeeds {
  feeds: MachineFeedView[];
}
export interface MachineSenders {
  senders: MachineSender[];
}
export interface MachineTests {
  tests: MachineTestView[];
}
export interface MachineEventPage {
  events: MachineEventView[];
  next: string | null;
}

export interface MachineTestView {
  id: string;
  sent: MachineSent;
  received_at: string;
  observed_at: string | null;
  result: MachineResult;
  evidence: "test";
  reason: MachineReason | null;
  read_with:
    | (Omit<MachineReadWith, "created_at"> & {
        asset_code: string;
        asset_name: string;
      })
    | null;
  reading: MachineReading | null;
}

export interface MachineFeedCreate {
  /** The caller's own, so a save sent again makes one feed. */
  id: string;
  name: string;
  sender_id: string;
}
export interface MachineSignalCreate extends MachineMapping {
  id: string;
  name: string;
}
export interface MachineSignalEdit extends MachineMapping {
  /** The mapping the form was opened on. */
  mapping: number;
}
/** What the Admin saw when they turned the feed on or off, or approved its changes. */
export interface MachineTurn {
  /** The feed's version then: a turn on or off since makes this one old. */
  version: number;
  /** Each signal then. A change to one leaves the feed's version as it was. */
  signals: { id: string; mapping: number }[];
}

export interface MachineSender {
  id: string;
  name: string;
  keys: string[];
}

/** What a sender says about a period it may have lost touch in (#1737). */
export const machinePeriodSays = ["sent", "lost"] as const;
/**
 * `sent`: it was collecting all through the period and has sent every event.
 * `lost`: what happened then can't be sent any more.
 */
export type MachinePeriodSays = (typeof machinePeriodSays)[number];

export type MachinePeriodRefused =
  | "period_invalid"
  | "period_id_reused"
  | "period_ahead"
  | "period_too_old"
  /**
   * A signal's change waits for an Admin, so Hum refuses its events and none of
   * them can have been sent. Only `sent` is refused for it, and the ID stays free.
   */
  | "signal_not_approved";

/** One answer for each period of a heartbeat, in its order. */
export interface MachinePeriodReceipt {
  /** Null when the period had no usable ID. */
  period_id: string | null;
  result: "saved" | "refused";
  reason: MachinePeriodRefused | null;
  message: string | null;
  /** The part that counts: all of it, or what late data still reaches back to. */
  counts: { from: string; until: string } | null;
  received_at: string | null;
  repeated: boolean;
}

export interface MachineHeartbeatReceipt {
  /**
   * `counted` shows the sender was there. `late` was sent longer ago than the
   * time Hum expects a heartbeat in, and `ahead` by a clock more than 5 minutes
   * ahead, so neither shows it is there now. `not_expected`: no Admin had set how
   * often this feed sends one, or had turned it on, when this was sent.
   */
  heartbeat: "counted" | "late" | "ahead" | "not_expected";
  /** When this heartbeat first arrived. */
  received_at: string;
  /**
   * One with this `sent_at` had already come, so it changed nothing and answers
   * as it first did. Its `periods` are each judged by their own IDs.
   */
  repeated: boolean;
  periods: MachinePeriodReceipt[];
}

/**
 * Whether the sender is there. It says nothing about a machine.
 * `off`: the feed isn't on. `unknown`: no heartbeat is expected, so silence
 * can't be told from a lost connection. `missing`: none came in time.
 * `connected`: one did, and a feed with no events then is quiet and healthy.
 */
export type MachineHealthState = "off" | "unknown" | "missing" | "connected";

export interface MachineSpan {
  from: string;
  until: string;
}
/** Time with no evidence that everything the machines sent is here. */
export interface MachineGap {
  from: string;
  /** Null when it is still going on. */
  until: string | null;
  /**
   * `missed`: no heartbeat in time. `not_expected`: none was asked for.
   * `lost`: the sender says so. `off`: the feed wasn't on, which includes the
   * time between a backup and its restore.
   */
  cause: "missed" | "not_expected" | "lost" | "off";
  /** The sender can still fill it with late data. False for good otherwise. */
  can_fill: boolean;
}

export interface MachineSignalCoverage {
  signal_id: string;
  name: string;
  /** When each approved mapping was in force. Null `until`: it still is. */
  in_force: { mapping: number; from: string; until: string | null }[];
  /** The last accepted reading by when it happened, never stretched past it. */
  last_valid: {
    reading: MachineReading;
    observed_at: string;
    evidence: MachineArrival;
    mapping: number;
  } | null;
}

/** What is known of one feed in one window (#1737). */
export interface MachineCoverage extends MachineSpan {
  as_of: string;
  /** How the sender is now, whatever the window. */
  health: {
    state: MachineHealthState;
    heartbeat_seconds: number | null;
    last_heartbeat_at: string | null;
    /** When an event last arrived, whatever Hum made of it. */
    last_received_at: string | null;
  };
  covered: MachineSpan[];
  gaps: MachineGap[];
  /**
   * From here, what is in neither `covered` nor `gaps` is still open: as of
   * `as_of`, the next heartbeat wasn't due yet. Null when the window holds no
   * such time. It is never after `until`, also when the window ends before now,
   * and once that heartbeat is missed the same window shows a gap instead.
   */
  waiting_from: string | null;
  /** The sender was heard again at `at`. It proves nothing about a machine. */
  reconnects: { lost_at: string; at: string }[];
  /** Events that happened in the window, or arrived in it when their time can't be used. */
  events: Record<Exclude<MachineEvidence, "test">, number>;
  signals: MachineSignalCoverage[];
  last_valid_at: string | null;
}

export type MachineFeedError =
  | { error: "bad_request" | "not_found" | "role_refused" }
  | ({ error: "invalid" } & MachineInvalid)
  | { error: "name_taken" | "id_taken" }
  /** Someone changed it since the caller read it. */
  | { error: "changed" }
  | { error: "no_signals" }
  | { error: "sender_unavailable" };

/** An accepted signal, for anyone who can read the asset. */
export interface AssetMachineSignal {
  signal_id: string;
  meaning: MachineMeaning;
  measures: string | null;
  reading: MachineReading;
  observed_at: string;
  sender_name: string;
}
export interface AssetMachineSignals {
  signals: AssetMachineSignal[];
}

/** Why, in plain words. `units` say what a unit reason is about: the event's, and the one set up. */
export function machineReasonText(
  reason: MachineEvidenceReason | MachineRefusedReason,
  units: { sent?: string | null; setUp?: string | null } = {},
): string {
  switch (reason) {
    case "quality_missing":
      return t("session.machine-feeds.reason.qualityMissing");
    case "quality_uncertain":
      return t("session.machine-feeds.reason.qualityUncertain");
    case "quality_bad":
      return t("session.machine-feeds.reason.qualityBad");
    case "unit_missing":
      return t("session.machine-feeds.reason.unitMissing");
    case "unit_uncertain":
      return t("session.machine-feeds.reason.unitUncertain", {
        unit: units.sent ?? "",
      });
    case "mapping_not_in_force":
      return t("session.machine-feeds.reason.mappingNotInForce");
    case "unknown_signal":
      return t("session.machine-feeds.reason.unknownSignal");
    case "asset_unavailable":
      return t("session.machine-feeds.reason.assetUnavailable");
    case "time_invalid":
      return t("session.machine-feeds.reason.timeInvalid");
    case "time_ahead":
      return t("session.machine-feeds.reason.timeAhead");
    case "time_too_old":
      return t("session.machine-feeds.reason.timeTooOld", {
        days: MACHINE_REPLAY_DAYS,
      });
    case "value_invalid":
      return t("session.machine-feeds.reason.valueInvalid");
    case "value_not_set_up":
      return t("session.machine-feeds.reason.valueNotSetUp");
    case "unit_wrong":
      return units.setUp
        ? t("session.machine-feeds.reason.unitWrong", {
            setUp: units.setUp,
            sent: units.sent ?? "",
          })
        : t("session.machine-feeds.reason.unitNotExpected", {
            sent: units.sent ?? "",
          });
    case "event_invalid":
      return t("session.machine-feeds.reason.eventInvalid");
    case "event_id_reused":
      return t("session.machine-feeds.reason.eventIdReused");
    case "signal_not_approved":
      return t("session.machine-feeds.reason.signalNotApproved");
  }
}

/** Why a period a sender told of wasn't saved. */
export function machinePeriodText(reason: MachinePeriodRefused): string {
  switch (reason) {
    case "period_invalid":
      return t("session.machine-feeds.period.invalid");
    case "period_id_reused":
      return t("session.machine-feeds.period.idReused");
    case "period_ahead":
      return t("session.machine-feeds.period.ahead");
    case "period_too_old":
      return t("session.machine-feeds.period.tooOld", {
        days: MACHINE_REPLAY_DAYS,
      });
    case "signal_not_approved":
      return t("session.machine-feeds.period.signalNotApproved");
  }
}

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
  reason: MachineReason | MachineRefusedReason,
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
    case "unknown_signal":
      return t("session.machine-feeds.reason.unknownSignal");
    case "asset_unavailable":
      return t("session.machine-feeds.reason.assetUnavailable");
    case "time_invalid":
      return t("session.machine-feeds.reason.timeInvalid");
    case "time_ahead":
      return t("session.machine-feeds.reason.timeAhead");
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

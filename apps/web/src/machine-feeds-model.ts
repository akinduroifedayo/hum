import { t } from "@hum/i18n/web";
import {
  MACHINE_TEXT_MAX,
  type MachineEventView,
  type MachineFeedView,
  type MachineField,
  type MachineFieldProblem,
  type MachineMapping,
  type MachineMeaning,
  type MachineReading,
  type MachineResult,
  type MachineSent,
  type MachineSignalView,
  type MachineTestView,
  machineNameProblem,
  machineReasonText,
  machineUnits,
  mappingProblem,
  mayHere,
  type Session,
  tidyMapping,
} from "@hum/session";
import { clockText, dateText, dayLabel } from "./audit-model.ts";
import type { MachineFailure } from "./machine-feeds-api.ts";
import { numberText, readingText } from "./meters-copy.ts";

/** What Settings › Machine feeds and an asset's Machine signals say (#1735). */

/** The site's Admins, the only ones the entry is there for. */
export const maySetUpMachineFeeds = (session: Session): boolean =>
  mayHere(session, "setUpMachineFeeds");

export const signalCountText = (count: number) =>
  t("web.machineFeeds.signalCount", { count });
const machineCountText = (signals: readonly { asset_id: string }[]) =>
  t("web.machineFeeds.machineCount", {
    count: new Set(signals.map(({ asset_id }) => asset_id)).size,
  });

/** `08:05:00`, 24-hour, site time: events come seconds apart. */
export function secondsText(iso: string, timeZone: string): string {
  const seconds = new Date(iso).getUTCSeconds();
  return `${clockText(iso, timeZone)}:${String(seconds).padStart(2, "0")}`;
}
/** `Thu 3 Dec, 08:05:00`. */
export const fullTime = (iso: string, timeZone: string) =>
  `${dayLabel(iso, timeZone)}, ${secondsText(iso, timeZone)}`;
/** `08:05:00`, with its day unless that is today. */
export function rowTime(iso: string, timeZone: string, now: Date): string {
  const day = dateText(iso, timeZone);
  const time = secondsText(iso, timeZone);
  return day === dateText(now.toISOString(), timeZone)
    ? time
    : `${day} ${time}`;
}
/** `Thu 3 Dec, 08:05`. */
export const minuteTime = (iso: string, timeZone: string) =>
  `${dayLabel(iso, timeZone)}, ${clockText(iso, timeZone)}`;

export function meaningText(meaning: MachineMeaning): string {
  switch (meaning) {
    case "state":
      return t("web.machineFeeds.meaning.state");
    case "fault":
      return t("web.machineFeeds.meaning.fault");
    case "hours":
      return t("web.machineFeeds.meaning.hours");
    case "cycles":
      return t("web.machineFeeds.meaning.cycles");
    case "condition":
      return t("web.machineFeeds.meaning.condition");
  }
}
export function meaningHelp(meaning: MachineMeaning): string {
  switch (meaning) {
    case "state":
      return t("web.machineFeeds.meaning.stateHelp");
    case "fault":
      return t("web.machineFeeds.meaning.faultHelp");
    case "hours":
      return t("web.machineFeeds.meaning.hoursHelp");
    case "cycles":
      return t("web.machineFeeds.meaning.cyclesHelp");
    case "condition":
      return t("web.machineFeeds.meaning.conditionHelp");
  }
}
const stateText = (state: "running" | "stopped") =>
  state === "running"
    ? t("web.machineFeeds.running")
    : t("web.machineFeeds.stopped");

/** The quiet line under a signal's meaning: what its values mean, or what it leaves alone. */
export function mappingLine(signal: MachineMapping): string {
  if (signal.meaning === "condition") return signal.measures ?? "";
  if (signal.meaning === "hours" || signal.meaning === "cycles")
    return t("web.machineFeeds.noMeter");
  const [first, ...rest] = signal.words.map((word) =>
    "means" in word
      ? t("web.machineFeeds.wordState", {
          value: word.value,
          state: stateText(word.means),
        })
      : `${word.value} ${word.text}`,
  );
  if (first === undefined) return "";
  if (signal.meaning === "state") return [first, ...rest].join(", ");
  return rest.length === 0
    ? first
    : t("web.machineFeeds.signal.moreCodes", { first, count: rest.length });
}

/** What a signal is about, without its value: `Bearing temperature`, or its meaning. */
export const signalTitle = (signal: {
  meaning: MachineMeaning;
  measures: string | null;
}) => signal.measures ?? meaningText(signal.meaning);

export function readingValue(reading: MachineReading): string {
  switch (reading.kind) {
    case "state":
      return stateText(reading.state);
    case "fault":
      return `${reading.code} ${reading.text}`;
    case "number":
      return readingText(reading.value, reading.unit);
  }
}

/** `71.5 °C` as it came, right or wrong. */
export function sentText({ value, unit }: MachineSent): string {
  if (value === null) return t("web.machineFeeds.noValue");
  const shown = typeof value === "number" ? numberText(value) : String(value);
  return unit === null ? shown : `${shown} ${unit}`;
}
/** `71.5 °C, good`, for one event's own sheet. */
export const sentInFull = (sent: MachineSent) =>
  t("web.machineFeeds.reading", {
    what: sentText(sent),
    value: sent.quality ?? t("web.machineFeeds.noQuality"),
  });

type Judged = Pick<MachineEventView, "sent" | "reason"> & {
  read_with: MachineMapping | null;
};
export const reasonText = ({ sent, reason, read_with }: Judged) =>
  reason &&
  machineReasonText(reason, { sent: sent.unit, setUp: read_with?.unit });

/** `Bearing temperature, 71.5 °C`: an event's name, or what it sent when Hum read nothing. */
export function eventTitle(event: MachineEventView): string {
  const { read_with, reading, sent } = event;
  return read_with && reading
    ? t("web.machineFeeds.reading", {
        what: signalTitle(read_with),
        value: readingValue(reading),
      })
    : t("web.machineFeeds.reading", {
        what: sent.signal,
        value: sentText(sent),
      });
}
/** The machine and what was measured, in the event list. A rejected one was read as nothing. */
export const readAs = ({ asset, read_with, reading }: MachineEventView) =>
  asset && read_with && reading
    ? t("web.machineFeeds.reading", {
        what: asset.name,
        value: signalTitle(read_with),
      })
    : t("web.machineFeeds.nothing");

/** `M-304, Bearing temperature, 71.5 °C at 08:05`, or a dash when Hum can't read it. */
export function testReadAs(test: MachineTestView, timeZone: string): string {
  const { read_with, reading, observed_at } = test;
  if (!read_with || !reading || !observed_at)
    return t("web.machineFeeds.nothing");
  const value = readingValue(reading);
  return t("web.machineFeeds.readingAt", {
    machine: read_with.asset_name,
    reading:
      reading.kind === "state"
        ? value
        : t("web.machineFeeds.reading", {
            what: signalTitle(read_with),
            value,
          }),
    time: clockText(observed_at, timeZone),
  });
}

export function resultText(result: MachineResult): string {
  switch (result) {
    case "accepted":
      return t("web.machineFeeds.events.accepted");
    case "held":
      return t("web.machineFeeds.events.held");
    case "rejected":
      return t("web.machineFeeds.events.rejected");
  }
}
export function testResultText(result: MachineResult): string {
  switch (result) {
    case "accepted":
      return t("web.machineFeeds.test.accepted");
    case "held":
      return t("web.machineFeeds.test.held");
    case "rejected":
      return t("web.machineFeeds.test.rejected");
  }
}

// One feed.

/** Signals an Admin changed or added since the feed was turned on. Hum refuses what comes for them. */
export const waitingSignals = (feed: MachineFeedView) =>
  feed.state === "on" ? feed.signals.filter((signal) => !signal.approved) : [];

/** Why a signal on a feed that is on isn't saved yet. */
export function waitingText(
  feed: Pick<MachineFeedView, "state">,
  signal: Pick<MachineSignalView, "approved" | "mapping">,
): string | null {
  if (feed.state !== "on" || signal.approved) return null;
  return signal.mapping === 1
    ? t("web.machineFeeds.signal.new")
    : t("web.machineFeeds.signal.changed");
}

export function stateWord(state: MachineFeedView["state"]): string {
  switch (state) {
    case "testing":
      return t("web.machineFeeds.state.testing");
    case "on":
      return t("web.machineFeeds.state.on");
    case "off":
      return t("web.machineFeeds.state.off");
    case "restored":
      return t("web.machineFeeds.state.restored");
  }
}
export function stateLine(feed: MachineFeedView, timeZone: string): string {
  const time = minuteTime(feed.state_since, timeZone);
  const name = feed.state_by;
  switch (feed.state) {
    case "testing":
      return t("web.machineFeeds.stateLine.testing");
    case "on":
      return name
        ? t("web.machineFeeds.stateLine.on", { time, name })
        : t("web.machineFeeds.stateLine.onNobody", { time });
    case "off":
      return name
        ? t("web.machineFeeds.stateLine.off", { time, name })
        : t("web.machineFeeds.stateLine.offNobody", { time });
    case "restored":
      return t("web.machineFeeds.stateLine.restored", { time });
  }
}
export function factsText(feed: MachineFeedView): string {
  const sender = feed.sender.name;
  return feed.signals.length === 0
    ? t("web.machineFeeds.factsNone", { sender })
    : t("web.machineFeeds.facts", {
        sender,
        signals: signalCountText(feed.signals.length),
        machines: machineCountText(feed.signals),
      });
}
/** `key …4T8c`. Only the end of a key is ever here. */
export const keysText = (keys: readonly string[]) =>
  keys.length === 0
    ? null
    : t("web.machineFeeds.keys", {
        count: keys.length,
        keys: keys.map((key) => `…${key}`).join(", "),
      });
export function senderProblemText({ sender }: MachineFeedView): string | null {
  const { name, problem } = sender;
  switch (problem) {
    case "no_key":
      return t("web.machineFeeds.sender.no_key", { name });
    case "no_access":
      return t("web.machineFeeds.sender.no_access", { name });
    case "read_only":
      return t("web.machineFeeds.sender.read_only", { name });
    case null:
      return null;
  }
}

/** The dialog that turns a feed on, or its changes on when it is on already. */
export function turnOnWords(feed: MachineFeedView, site: string) {
  const { name, state, signals } = feed;
  const changes = state === "on";
  return {
    title: changes
      ? t("web.machineFeeds.on.changesTitle", { name, site })
      : t("web.machineFeeds.on.title", { name, site }),
    body: changes
      ? t("web.machineFeeds.on.changesBody")
      : t("web.machineFeeds.on.body", {
          signals: signalCountText(signals.length),
          machines: machineCountText(signals),
        }),
    /** What is about to change, one line for each signal. */
    lines: waitingSignals(feed).map((signal) =>
      signalLine(signal, signal.asset_name, mappingLine(signal)),
    ),
    keep: changes
      ? t("web.machineFeeds.on.keepAsIs")
      : state === "testing"
        ? t("web.machineFeeds.on.keep")
        : t("web.machineFeeds.on.keepOff"),
  };
}
/** Every code, not only the first: what an Admin approves is shown whole. */
const setupLine = (signal: MachineSignalView) =>
  signal.meaning === "fault"
    ? signal.words
        .map((word) => ("text" in word ? `${word.value} ${word.text}` : ""))
        .join(", ")
    : mappingLine(signal);
const signalLine = (signal: MachineSignalView, machine: string, how: string) =>
  `${signal.name}: ${[machine, meaningText(signal.meaning), how, signal.unit].filter(Boolean).join(", ")}`;

/** Someone got there first, or no signal is left: there is nothing to ask. */
export const nothingToTurn = (to: "on" | "off", feed: MachineFeedView) =>
  to === "off"
    ? feed.state !== "on"
    : feed.signals.length === 0 ||
      (feed.state === "on" && waitingSignals(feed).length === 0);

/** Nothing the Admin can see has changed since: not the feed, a signal's setup, or what is turned on. */
export const sameFeed = (seen: MachineFeedView, now: MachineFeedView) =>
  seen.version === now.version &&
  seen.signals.length === now.signals.length &&
  seen.signals.every((signal) =>
    now.signals.some(
      ({ id, mapping, approved }) =>
        id === signal.id &&
        mapping === signal.mapping &&
        approved === signal.approved,
    ),
  );

/**
 * What the open dialog is about: `opened`, the feed as it was then; `changed`,
 * the feed as it is now, after Hum found it had changed; or `unread`, changed
 * but not loaded, so there is nothing to approve.
 */
export type TurnLook = "opened" | "changed" | "unread";

export interface TurnWords {
  title: string;
  intro: string;
  /** Why the dialog is not as it opened. */
  notice: string | null;
  lines: { text: string; waiting: string | null }[];
  keep: string;
  /** Null when the only thing left is to close. */
  go: string | null;
  /** Focus goes to what the dialog says, so a key pressed again can't close it unread. */
  readFirst?: boolean;
}

/** The dialog that turns a feed on or off, whatever became of the feed since. */
export function turnWords(
  to: "on" | "off",
  feed: MachineFeedView,
  look: TurnLook,
  site: string,
  timeZone: string,
): TurnWords {
  const { name } = feed;
  const close = {
    intro: "",
    lines: [],
    keep: t("web.machineFeeds.turn.close"),
    go: null,
  };
  if (look === "unread")
    return {
      ...close,
      title: t("web.machineFeeds.turn.changedTitle", { name }),
      notice: t("web.machineFeeds.turn.sinceUnread"),
    };
  const lines = feed.signals.map((signal) => ({
    text: signalLine(
      signal,
      `${signal.asset_name} ${signal.asset_code}`,
      setupLine(signal),
    ),
    waiting: waitingText(feed, signal),
  }));
  if (look === "changed" && nothingToTurn(to, feed)) {
    if (to === "off")
      return {
        ...close,
        title: t("web.machineFeeds.turn.alreadyOff", { name }),
        intro: stateLine(feed, timeZone),
        notice: t("web.machineFeeds.turn.nothingOff"),
      };
    if (feed.signals.length === 0)
      return {
        ...close,
        title: t("web.machineFeeds.turn.noSignals", { name }),
        intro: stateLine(feed, timeZone),
        notice: t("web.machineFeeds.turn.nothingSignals"),
      };
    return {
      ...close,
      title: t("web.machineFeeds.turn.alreadyOn", { name }),
      intro: stateLine(feed, timeZone),
      notice: t("web.machineFeeds.turn.nothingOn"),
      lines,
    };
  }
  if (look === "changed")
    return {
      ...close,
      title: t("web.machineFeeds.turn.changedTitle", { name }),
      intro: stateLine(feed, timeZone),
      notice: t("web.machineFeeds.turn.changedNow"),
      lines,
      readFirst: true,
    };
  if (to === "off")
    return {
      title: t("web.machineFeeds.off.title", { name, site }),
      intro: t("web.machineFeeds.off.body"),
      notice: null,
      lines: [],
      keep: t("web.machineFeeds.off.keep"),
      go: t("web.machineFeeds.off.go"),
    };
  const asked = turnOnWords(feed, site);
  return {
    title: asked.title,
    intro: asked.body,
    notice: null,
    lines: asked.lines.map((text) => ({ text, waiting: null })),
    keep: asked.keep,
    go: t("web.machineFeeds.on.go"),
  };
}

/** What the Admin sees, so nothing changed since is turned on or off with it. */
export const seenFeed = ({ version, signals }: MachineFeedView) => ({
  version,
  signals: signals.map(({ id, mapping }) => ({ id, mapping })),
});

export const feedAddress = (
  origin: string,
  siteId: string,
  feedId: string,
  test: boolean,
) =>
  `${origin}/api/sites/${siteId}/machine-events/${feedId}${test ? "/test" : ""}`;

// The signal form.

export interface SignalDraft {
  name: string;
  asset: string | null;
  meaning: MachineMeaning | null;
  measures: string;
  unit: string;
  /** Values that mean running, and those that mean stopped, with commas between. */
  running: string;
  stopped: string;
  /** `key` holds a row's place while it is typed in. */
  codes: readonly { key: number; value: string; text: string }[];
}
export type SignalProblems = Partial<Record<MachineField, string>>;

export function draftOf(signal: MachineSignalView | null): SignalDraft {
  const valuesFor = (means: string) =>
    (signal?.words ?? [])
      .flatMap((word) =>
        "means" in word && word.means === means ? [word.value] : [],
      )
      .join(", ");
  const codes = (signal?.words ?? []).flatMap((word, key) =>
    "text" in word ? [{ key, value: word.value, text: word.text }] : [],
  );
  return {
    name: signal?.name ?? "",
    asset: signal?.asset_id ?? null,
    meaning: signal?.meaning ?? null,
    measures: signal?.measures ?? "",
    unit: signal?.unit ?? "",
    running: valuesFor("running"),
    stopped: valuesFor("stopped"),
    codes: codes.length > 0 ? codes : [{ key: 0, value: "", text: "" }],
  };
}

const NO_UNITS: readonly string[] = [];
export const unitsFor = (meaning: MachineMeaning | null): readonly string[] =>
  meaning ? machineUnits[meaning] : NO_UNITS;

/** Another meaning keeps a unit only where it still fits. */
export const meaningPatch = (
  draft: SignalDraft,
  meaning: MachineMeaning,
): Partial<SignalDraft> => ({
  meaning,
  unit: unitsFor(meaning).includes(draft.unit) ? draft.unit : "",
});

const values = (typed: string) =>
  typed
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

const signalFieldProblem = (
  field: MachineField,
  problem: MachineFieldProblem,
): string => {
  switch (problem) {
    case "blank":
      return field === "name" || field === "measures" || field === "words"
        ? t("web.machineFeeds.problem.blank")
        : t("web.machineFeeds.problem.choose");
    case "too_long":
      return t("web.machineFeeds.problem.too_long", { max: MACHINE_TEXT_MAX });
    case "repeated":
      return t("web.machineFeeds.problem.repeated");
    case "unknown":
      return field === "asset"
        ? t("web.machineFeeds.problem.asset")
        : t("web.machineFeeds.problem.unknown");
  }
};

/** The draft as it would be sent, or what to put right first. */
export function readDraft(
  draft: SignalDraft,
):
  | { mapping: MachineMapping; problems?: undefined }
  | { mapping?: undefined; problems: SignalProblems } {
  const problems: SignalProblems = {};
  const name = machineNameProblem(draft.name);
  if (name) problems.name = signalFieldProblem("name", name.problem);
  if (!draft.asset) problems.asset = signalFieldProblem("asset", "blank");
  if (!draft.meaning) problems.meaning = signalFieldProblem("meaning", "blank");
  if (!draft.meaning) return { problems };
  const mapping = tidyMapping({
    asset_id: draft.asset ?? "",
    meaning: draft.meaning,
    measures: draft.measures,
    unit: draft.unit || null,
    words:
      draft.meaning === "state"
        ? [
            ...values(draft.running).map((value) => ({
              value,
              means: "running" as const,
            })),
            ...values(draft.stopped).map((value) => ({
              value,
              means: "stopped" as const,
            })),
          ]
        : draft.codes
            .filter(({ value, text }) => value.trim() || text.trim())
            .map(({ value, text }) => ({ value, text })),
  });
  // One wrong field can hide the next, so a missing machine doesn't.
  const wrong = mappingProblem({
    ...mapping,
    asset_id: mapping.asset_id || "-",
  });
  if (wrong)
    problems[wrong.field] = signalFieldProblem(wrong.field, wrong.problem);
  if (wrong?.field === "measures" && !mapping.unit)
    problems.unit = signalFieldProblem("unit", "blank");
  return Object.keys(problems).length > 0 ? { problems } : { mapping };
}
export const draftChanged = (now: SignalDraft, was: SignalDraft) =>
  JSON.stringify(now) !== JSON.stringify(was);

/** A test event for one signal, as a gateway would send it now. */
export function exampleEvent(
  signal: MachineSignalView | undefined,
  now: Date,
): string {
  const [word] = signal?.words ?? [];
  const value = word ? word.value : signal?.meaning === "condition" ? 71.5 : 12;
  return JSON.stringify(
    {
      event_id: "t-1",
      signal: signal?.name ?? "",
      observed_at: now.toISOString().replace(/\.\d+Z$/, "Z"),
      value,
      ...(signal?.unit ? { unit: signal.unit } : {}),
      quality: "good",
    },
    null,
    2,
  );
}
/** What was typed, for Hum to judge. Null when it isn't JSON at all. */
export function typedEvent(typed: string): { event: unknown } | null {
  try {
    return { event: JSON.parse(typed) as unknown };
  } catch {
    return null;
  }
}

/** `not_yet`: no answer came, and the read after it shows the change isn't there so far. */
export type ChangeFailure = MachineFailure | { error: "not_yet" };

/** Hum may have made the change all the same: no answer came, or one that can't tell. */
export const maybeSaved = (failure: MachineFailure) =>
  failure.error === "no_connection" ||
  (failure.error === "server_error" &&
    (failure.status < 400 || failure.status === 408 || failure.status >= 500));

/** Why a change didn't save, in words. */
export function failureText(
  failure: ChangeFailure,
  what: "change" | "removal" = "change",
): string {
  const removal = what === "removal";
  if (failure.error === "not_yet")
    return removal
      ? t("web.machineFeeds.failure.notRemovedYet")
      : t("web.machineFeeds.failure.notYet");
  if (removal && failure.error === "changed")
    return t("web.machineFeeds.failure.notRemoved");
  if (maybeSaved(failure))
    return removal
      ? t("web.machineFeeds.failure.unsureRemoved")
      : t("web.machineFeeds.failure.unsure");
  switch (failure.error) {
    case "name_taken":
      return t("web.machineFeeds.failure.name_taken");
    case "not_found":
      return t("web.machineFeeds.failure.not_found");
    case "sender_unavailable":
      return t("web.machineFeeds.failure.sender_unavailable");
    case "no_signals":
      return t("web.machineFeeds.failure.no_signals");
    case "invalid":
      return signalFieldProblem(failure.field, failure.problem);
    default:
      return t("web.machineFeeds.failure.server");
  }
}
/** A dialog's own note. `offline` is what the browser says; `online` is false when only Hum is out of reach too. */
export function failureNote(
  failure: ChangeFailure | null,
  { online, offline }: { online: boolean; offline: boolean },
  what: "change" | "removal" = "change",
): string | null {
  if (failure === null) return online ? null : t("web.machineFeeds.offline");
  if (offline && failure.error !== "not_yet" && maybeSaved(failure))
    return what === "removal"
      ? t("web.machineFeeds.failure.unsureRemovedOffline")
      : t("web.machineFeeds.failure.unsureOffline");
  return failureText(failure, what);
}
/**
 * What a save did, from the record Hum answered with. An add is sent again under
 * the same id, so one whose first answer was lost comes back as Hum saved it
 * then, whatever was typed since.
 */
const savedText = (name: string, asAsked: boolean) =>
  asAsked
    ? t("web.machineFeeds.said.saved", { name })
    : t("web.machineFeeds.said.alreadyHad", { name });
export const feedSaved = (
  asked: { name: string; sender_id?: string },
  { name, sender }: MachineFeedView,
) =>
  savedText(
    name,
    name === asked.name &&
      (asked.sender_id === undefined || sender.id === asked.sender_id),
  );
export const signalSaved = (
  asked: MachineMapping & { name: string },
  signal: MachineSignalView,
) =>
  savedText(
    signal.name,
    signal.name === asked.name &&
      JSON.stringify(tidyMapping(signal)) ===
        JSON.stringify(tidyMapping(asked)),
  );

/**
 * What a form's record is once Hum refused a save made on an older look: as it
 * is now, gone, or `unread` when that couldn't be loaded.
 */
export type Since<T> = T | "gone" | "unread";

/** Hum doesn't say who made the change. It can be this Admin's own save, whose answer was lost. */
export const signalSince = (
  now: Since<MachineSignalView>,
  shown: boolean,
): string =>
  now === "gone"
    ? t("web.machineFeeds.signal.gone")
    : now === "unread"
      ? t("web.machineFeeds.signal.sinceUnread")
      : shown
        ? t("web.machineFeeds.signal.sinceShown")
        : t("web.machineFeeds.signal.since", {
            setup: [
              `${now.asset_name} ${now.asset_code}`,
              meaningText(now.meaning),
              setupLine(now),
              now.unit,
            ]
              .filter(Boolean)
              .join(", "),
          });
export const renameSince = (
  now: Since<MachineFeedView>,
  shown: boolean,
): string =>
  now === "gone"
    ? t("web.machineFeeds.failure.not_found")
    : now === "unread"
      ? t("web.machineFeeds.rename.sinceUnread")
      : shown
        ? t("web.machineFeeds.rename.sinceShown")
        : t("web.machineFeeds.rename.since", { name: now.name });

/** A refused signal goes on its field; anything else is the form's own note. */
export function signalFailure(failure: MachineFailure): {
  problems: SignalProblems;
  note: string | null;
} {
  if (failure.error === "name_taken")
    return {
      problems: { name: t("web.machineFeeds.failure.signal_taken") },
      note: null,
    };
  if (failure.error === "invalid")
    return { problems: { [failure.field]: failureText(failure) }, note: null };
  return { problems: {}, note: failureText(failure) };
}

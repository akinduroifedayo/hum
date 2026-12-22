import type { Backlog } from "./backlog.ts";
import {
  type BacklogTargetLine,
  backlogTargetLines,
} from "./backlog-limits.ts";
import {
  type BacklogReport,
  type BacklogView,
  type BacklogViewSettings,
  backlogMeasureTexts,
  backlogReport,
  backlogReportCopy,
  judgeBacklogSelection,
} from "./backlog-report.ts";
import {
  openSavedBacklogView,
  parseBacklogViewSettings,
} from "./backlog-view.ts";
import { isObject, isUuid, SessionViewError, str } from "./parse.ts";
import {
  type PmComplianceViewSettings,
  parsePmComplianceViewSettings,
} from "./pm-compliance-saved-view.ts";
import {
  judgePmCompliance,
  type PmComplianceAnswer,
  type PmComplianceJudgement,
} from "./pm-compliance-view.ts";

const homePinKinds = ["backlog", "pm_compliance"] as const;
export type HomePinKind = (typeof homePinKinds)[number];

const homePinLinks = ["linked", "copy"] as const;
/** A linked pin follows its saved view; a copy keeps the settings it was made with. */
export type HomePinLink = (typeof homePinLinks)[number];

export interface AddHomePin {
  kind: HomePinKind;
  view_id: string;
  link: HomePinLink;
}

interface PlacedPin extends AddHomePin {
  id: string;
}

export interface AvailableHomePin<K extends HomePinKind, S> extends PlacedPin {
  kind: K;
  state: "available";
  name: string;
  settings: S;
}

export interface RemovedHomePin extends PlacedPin {
  link: "linked";
  state: "source_removed";
}

type AvailableBacklogPin = AvailableHomePin<"backlog", BacklogViewSettings>;
type AvailablePmPin = AvailableHomePin<
  "pm_compliance",
  PmComplianceViewSettings
>;

/** A person's own pin at one site: settings, never the records. */
export type HomePin = AvailableBacklogPin | AvailablePmPin | RemovedHomePin;

export type HomePinRefusal =
  | { error: "not_found" }
  | { error: "home_pin_changed" };

const kindOf = (value: unknown): HomePinKind | undefined =>
  homePinKinds.find((kind) => kind === value);

const linkOf = (value: unknown): HomePinLink | undefined =>
  homePinLinks.find((link) => link === value);

export function parseAddHomePin(
  body: unknown,
): AddHomePin | { error: "bad_request"; field: keyof AddHomePin } {
  const refuse = (field: keyof AddHomePin) =>
    ({ error: "bad_request", field }) as const;
  const kind = isObject(body) ? kindOf(body.kind) : undefined;
  if (!isObject(body) || !kind) return refuse("kind");
  const { view_id } = body;
  if (!isUuid(view_id)) return refuse("view_id");
  const link = body.link === undefined ? "linked" : linkOf(body.link);
  if (!link) return refuse("link");
  return { kind, view_id: view_id.toLowerCase(), link };
}

export function parseHomePin(value: unknown): HomePin {
  const kind = isObject(value) ? kindOf(value.kind) : undefined;
  if (!isObject(value) || !kind)
    throw new SessionViewError("pin is not a kind Hum knows");
  const link = linkOf(value.link);
  if (!link) throw new SessionViewError("pin.link is not a link");
  const placed = {
    id: str(value.id, "pin.id"),
    view_id: str(value.view_id, "pin.view_id"),
    link,
  };
  if (value.state === "source_removed") {
    if (link !== "linked")
      throw new SessionViewError("pin.link is a copy, which has no source");
    return { ...placed, kind, link, state: "source_removed" };
  }
  if (value.state !== "available")
    throw new SessionViewError("pin.state is not a state");
  const shown = {
    ...placed,
    state: "available",
    name: str(value.name, "pin.name"),
  } as const;
  switch (kind) {
    case "backlog":
      return {
        ...shown,
        kind,
        settings: parseBacklogViewSettings(value.settings),
      };
    case "pm_compliance":
      return {
        ...shown,
        kind,
        settings: parsePmComplianceViewSettings(value.settings),
      };
  }
}

export function parseHomePins(body: unknown): HomePin[] {
  if (!isObject(body) || !Array.isArray(body.pins))
    throw new SessionViewError("pins is not a list");
  const pins = body.pins.map(parseHomePin);
  if (new Set(pins.map((pin) => pin.id)).size !== pins.length)
    throw new SessionViewError("pins lists a pin twice");
  return pins;
}

type NoNumbersCard =
  | { state: "source_removed"; id: string }
  /** The report isn't read, so there is no number: never zero. */
  | { state: "unread"; id: string; name: string };

export type BacklogPinCard =
  | NoNumbersCard
  | {
      state: "shown";
      id: string;
      name: string;
      view: BacklogView;
      report: BacklogReport;
      /** Both measures, the view's own first. */
      measures: [first: string, second: string];
      /** The leading warning first; empty for part of the site. */
      targets: BacklogTargetLine[];
      /** Stands where the targets would, for part of the site. */
      targetNote: string | null;
    };

/** A pin over the Backlog its reader may see now, worked out as Reports does. */
export function backlogPinCard(
  pin: AvailableBacklogPin | RemovedHomePin,
  backlog: Backlog | null,
): BacklogPinCard {
  const { id } = pin;
  if (pin.state === "source_removed") return { state: "source_removed", id };
  const { name } = pin;
  if (!backlog) return { state: "unread", id, name };
  const view = openSavedBacklogView(pin);
  const report = backlogReport(backlog.orders, view);
  const judgement = judgeBacklogSelection(report, backlog.limits);
  return {
    state: "shown",
    id,
    name,
    view,
    report,
    measures: backlogMeasureTexts(report, view.measure),
    targets: judgement ? backlogTargetLines(judgement) : [],
    targetNote: judgement ? null : backlogReportCopy.targetSubset,
  };
}

export type PmPinCard =
  | NoNumbersCard
  | {
      state: "shown";
      id: string;
      name: string;
      /** What Reports opens with. */
      view: PmComplianceViewSettings;
      /** The answer Reports shows for the same range and filters. */
      answer: PmComplianceAnswer;
      /** Null for part of the site. */
      judgement: PmComplianceJudgement | null;
      /** Stands where the target would, for part of the site. */
      targetNote: string | null;
    };

/**
 * A pin over the PM compliance its reader may see now. `read` finds the answer
 * to the pin's settings as they are, so one read for older settings never shows.
 */
export function pmPinCard(
  pin: AvailablePmPin | RemovedHomePin,
  read: (view: PmComplianceViewSettings) => PmComplianceAnswer | null,
): PmPinCard {
  const { id } = pin;
  if (pin.state === "source_removed") return { state: "source_removed", id };
  const { name, settings: view } = pin;
  const answer = read(view);
  if (!answer) return { state: "unread", id, name };
  const judgement = judgePmCompliance(answer);
  return {
    state: "shown",
    id,
    name,
    view,
    answer,
    judgement,
    targetNote: judgement ? null : backlogReportCopy.targetSubset,
  };
}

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

const homePinLinks = ["linked", "copy"] as const;
/** A linked pin follows its saved view; a copy keeps the settings it was made with. */
export type HomePinLink = (typeof homePinLinks)[number];

export interface AddHomePin {
  kind: "backlog";
  view_id: string;
  link: HomePinLink;
}

interface PlacedPin extends AddHomePin {
  id: string;
}

export interface AvailableHomePin extends PlacedPin {
  state: "available";
  name: string;
  settings: BacklogViewSettings;
}

export interface RemovedHomePin extends PlacedPin {
  link: "linked";
  state: "source_removed";
}

/** A person's own pin at one site: settings, never the work orders. */
export type HomePin = AvailableHomePin | RemovedHomePin;

export type HomePinRefusal =
  | { error: "not_found" }
  | { error: "home_pin_changed" };

const linkOf = (value: unknown): HomePinLink | undefined =>
  homePinLinks.find((link) => link === value);

export function parseAddHomePin(
  body: unknown,
): AddHomePin | { error: "bad_request"; field: keyof AddHomePin } {
  const refuse = (field: keyof AddHomePin) =>
    ({ error: "bad_request", field }) as const;
  if (!isObject(body) || body.kind !== "backlog") return refuse("kind");
  const { view_id } = body;
  if (!isUuid(view_id)) return refuse("view_id");
  const link = body.link === undefined ? "linked" : linkOf(body.link);
  if (!link) return refuse("link");
  return { kind: "backlog", view_id: view_id.toLowerCase(), link };
}

export function parseHomePin(value: unknown): HomePin {
  if (!isObject(value) || value.kind !== "backlog")
    throw new SessionViewError("pin is not a kind Hum knows");
  const link = linkOf(value.link);
  if (!link) throw new SessionViewError("pin.link is not a link");
  const pin: PlacedPin = {
    id: str(value.id, "pin.id"),
    kind: "backlog",
    view_id: str(value.view_id, "pin.view_id"),
    link,
  };
  switch (value.state) {
    case "source_removed":
      if (link !== "linked")
        throw new SessionViewError("pin.link is a copy, which has no source");
      return { ...pin, link, state: "source_removed" };
    case "available":
      return {
        ...pin,
        state: "available",
        name: str(value.name, "pin.name"),
        settings: parseBacklogViewSettings(value.settings),
      };
  }
  throw new SessionViewError("pin.state is not a state");
}

export function parseHomePins(body: unknown): HomePin[] {
  if (!isObject(body) || !Array.isArray(body.pins))
    throw new SessionViewError("pins is not a list");
  const pins = body.pins.map(parseHomePin);
  if (new Set(pins.map((pin) => pin.id)).size !== pins.length)
    throw new SessionViewError("pins lists a pin twice");
  return pins;
}

export type BacklogPinCard =
  | { state: "source_removed"; id: string }
  /** Backlog isn't read, so there is no number: never zero. */
  | { state: "unread"; id: string; name: string }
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
  pin: HomePin,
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

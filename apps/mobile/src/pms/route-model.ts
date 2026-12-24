import {
  PM_DEFAULT_SHARE,
  type PmCapabilities,
  type PmRowSkipTarget,
  type PmView,
  pmPlannerFlag,
  pmRowFlagText,
  pmSkipTarget,
  type RouteOutcome,
  type RouteOutcomeLines,
  type RouteOutcomeTone,
  type RouteRow,
  type RouteStop,
  type RouteStopView,
  routeAssetLabel,
  routeDayText,
  routeDoneOf,
  routeDueDay,
  routeList,
  routeLiveStops,
  routeOutcomeLines,
  routeRetiredStops,
  routeStopPaused,
  routeView,
  siteToday,
} from "@hum/session";
import type { IconName } from "../shell/icons";
import { pmCopy } from "./copy.ts";
import {
  nextText,
  type PmPill,
  type PmStateNote,
  pmListScreen,
  stateNotes,
} from "./model.ts";
import { routeCopy } from "./route-copy.ts";
import type { RouteNode } from "./route-store.ts";

export interface RouteEntry {
  node: RouteNode;
  view: PmView<RouteRow>;
  /** Newest cycle first, as last synced. */
  history: RouteOutcome[];
}

/** Every route at the site as last synced; a pending skip never changes them. */
export function routeEntries(
  nodes: readonly RouteNode[],
  siteShare: number | null,
): RouteEntry[] {
  return nodes.map((node) => ({
    node,
    view: routeView(node.pm, siteShare ?? PM_DEFAULT_SHARE),
    history: node.history,
  }));
}

export type PmKind = "all" | "assets" | "routes";

type AssetScreen = ReturnType<typeof pmListScreen>["screen"];
type AssetList = Extract<AssetScreen, { kind: "list" }>["list"];

export type PmsListScreen =
  | Exclude<AssetScreen, { kind: "list" }>
  /** `Routes` chosen at a site with none. */
  | { kind: "no_routes" }
  | { kind: "list"; routes: RouteEntry[]; list: AssetList | null };

/** The PM list with its Routes group: routes first, then PMs by asset. */
export function pmsListScreen(
  input: Parameters<typeof pmListScreen>[0] & {
    routes: readonly RouteEntry[];
    kind: PmKind;
  },
): { screen: PmsListScreen; notice: "offline" | "failed" | null } {
  const { screen: assets, notice } = pmListScreen(input);
  if (
    assets.kind === "loading" ||
    assets.kind === "failed" ||
    assets.kind === "uncached" ||
    (assets.kind === "empty" && input.routes.length === 0)
  )
    return { screen: assets, notice };
  if (input.kind === "routes" && input.routes.length === 0)
    return { screen: { kind: "no_routes" }, notice };
  const byId = new Map(input.routes.map((e) => [e.node.pm.id, e]));
  const routes =
    input.kind === "assets"
      ? []
      : routeList(
          input.routes.map((e) => e.view),
          input.filter,
        ).flatMap((view) => byId.get(view.pm.id) ?? []);
  const list =
    input.kind !== "routes" && assets.kind === "list" ? assets.list : null;
  if (routes.length === 0 && !list)
    return { screen: { kind: "no_matches", ...input.filter }, notice };
  return { screen: { kind: "list", routes, list }, notice };
}

/** `Packaging › Line 3`. */
export function routePathText(pm: Pick<RouteRow, "location">): string {
  return pm.location?.path.join(" › ") ?? routeCopy.locationUnknown;
}

/** `Packaging › Line 3 · 8 checkpoints · Every 7 days`. */
export function routeLineText(pm: RouteRow): string {
  return routeCopy.line(
    routePathText(pm),
    routeCopy.checkpointCount(routeLiveStops(pm).length),
    pmCopy.every(pm.interval_days),
  );
}

/** `4 checkpoints · Every 7 days`, under a route's place in the list. */
export function routeListLine(pm: RouteRow): string {
  return [
    routeCopy.checkpointCount(routeLiveStops(pm).length),
    pmCopy.every(pm.interval_days),
  ].join(" · ");
}

export function routePageLine(pm: RouteRow): string {
  return routeCopy.pageLine(routePathText(pm), pmCopy.every(pm.interval_days));
}

export function routeNextText(next: PmView<RouteRow>["next"]): string {
  if (next.kind === "date") return routeDayText(next.due_on);
  if (next.kind === "not_scheduled") return routeCopy.noNextDue;
  return nextText(next);
}

/** `Next due Mon 21 Dec`: the next cycle, whatever work order is open. */
export function routeRowNext(view: PmView<RouteRow>): string {
  return view.next.kind === "date"
    ? routeCopy.nextDueOn(routeNextText(view.next))
    : routeNextText(view.next);
}

/** `WO-2531 open · due Mon 14 Dec`, with the order's own due date. */
export function routeRowOrder({ pm }: PmView<RouteRow>): string | null {
  const open = pm.open_work_order;
  if (!open) return null;
  const order = open.code
    ? routeCopy.orderOpen(open.code)
    : routeCopy.orderOpenNoCode;
  return open.due_on
    ? routeCopy.orderOpenDue(order, routeDayText(open.due_on))
    : order;
}

/** The PM state notes; the readout already says every asset is paused. */
export function routeStateNotes(
  view: PmView<RouteRow>,
  timeZone: string,
): PmStateNote[] {
  return stateNotes(
    { view: { ...view, pausedBy: null }, asset: { name: "" } },
    timeZone,
  ).map((note) =>
    note.key === "ended" ? { ...note, body: routeCopy.endedNote } : note,
  );
}

/** A row's extra line, when the switched-off route's order needs a decision. */
export function routeRowFlag(view: PmView<RouteRow>): string | null {
  return view.open && pmPlannerFlag(view)
    ? pmRowFlagText(view.open.code)
    : null;
}

const toneOf = {
  clear: "clear",
  amber: "amber",
  neutral: "slate",
} as const satisfies Record<RouteOutcomeTone, PmPill["tone"]>;

const neutralIcons: Record<
  Exclude<RouteOutcomeLines["kind"], "counts">,
  IconName
> = { skipped: "ban", paused: "pause", switched_off: "lock" };

export interface RouteOutcomeText {
  pill: PmPill;
  detail: string | null;
  history: string | null;
}

/** A route cycle's outcome: `6 of 7 on time` and what wasn't. */
export function routeOutcomeText(
  outcome: RouteOutcome,
  stops: RouteRow["stops"],
): RouteOutcomeText {
  const { kind, tone, title, detail, history } = routeOutcomeLines(
    outcome,
    stops,
  );
  return {
    pill: {
      label: title,
      tone: toneOf[tone],
      icon:
        kind === "counts"
          ? tone === "clear"
            ? "check"
            : "warning"
          : neutralIcons[kind],
    },
    detail,
    history,
  };
}

/** `In 2 days · every Monday`, or what brings a paused route back. */
export function routeNextDetail(
  view: PmView<RouteRow>,
  today: string,
): string | null {
  if (view.state === "paused") return routeCopy.resumes;
  if (view.next.kind !== "date") return null;
  const { in_days: days, weekday } = routeDueDay(
    view.next.due_on,
    view.pm,
    today,
  );
  const when =
    days === 0
      ? routeCopy.today
      : days > 0
        ? routeCopy.inDays(days)
        : routeCopy.daysAgo(-days);
  return weekday ? `${when} · ${routeCopy.everyWeekday(weekday)}` : when;
}

/** When the open order is due, who has it and how far it is, or what became of the last. */
export function routeOrderDetail(view: PmView<RouteRow>): string | null {
  const { open_work_order: open, last_outcome: last } = view.pm;
  if (open) {
    const done = open.progress && routeDoneOf(open.progress);
    return (
      [
        open.due_on && routeCopy.orderDue(routeDayText(open.due_on)),
        done && routeCopy.doneOf(done.done, done.of),
      ]
        .filter(Boolean)
        .join(" · ") || null
    );
  }
  return view.state === "paused" &&
    last?.outcome === "paused" &&
    last.work_order_code
    ? routeCopy.wasCancelled(last.work_order_code)
    : null;
}

/** `4 steps · 1 reading`. */
export function stopWorkText(
  stop: Pick<RouteStop, "checklist" | "readings">,
): string {
  return (
    [
      stop.checklist.length > 0 && routeCopy.steps(stop.checklist.length),
      stop.readings.length > 0 && routeCopy.readings(stop.readings.length),
    ]
      .filter(Boolean)
      .join(" · ") || routeCopy.noWork
  );
}

export interface RouteStopLine {
  steps: RouteStopView["checklist"];
  id: string;
  number: number;
  name: string;
  code: string | null;
  work: string;
  paused: boolean;
}

export function routeStopLines(pm: Pick<RouteRow, "stops">): RouteStopLine[] {
  return routeLiveStops(pm).map((stop, index) => ({
    id: stop.asset_id,
    number: index + 1,
    name: stop.asset_name ?? stop.asset_code ?? routeCopy.unnamedAsset,
    code: stop.asset_name ? stop.asset_code : null,
    work: stopWorkText(stop),
    steps: stop.checklist,
    paused: routeStopPaused(stop),
  }));
}

/** One note for each stop a Retired asset took off the route for good. */
export function routeRetiredNotes(
  pm: Pick<RouteRow, "stops">,
  timeZone: string,
): { id: string; title: string; day: string | null }[] {
  return routeRetiredStops(pm).map((stop: RouteStopView) => ({
    id: stop.asset_id,
    title: routeCopy.retired(routeAssetLabel(stop) ?? routeCopy.unnamedAsset),
    day: stop.retired_at
      ? routeDayText(siteToday(new Date(stop.retired_at), timeZone))
      : null,
  }));
}

/**
 * `Skip cycle` for a role that may skip, while no skip of this person's is
 * on its way. With every asset paused no cycle is due, so there's nothing to
 * skip.
 */
export function routeSkipOffer(
  entry: RouteEntry,
  may: Pick<PmCapabilities, "skip">,
): PmRowSkipTarget | null {
  if (!may.skip || entry.node.skip) return null;
  const target = pmSkipTarget(entry.view);
  return target && { ...target, due_reading: null };
}

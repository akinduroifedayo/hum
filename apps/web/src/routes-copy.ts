import { t } from "@hum/i18n/web";
import {
  assetStateLabels,
  MAX_ROUTE_STOPS,
  MAX_TEMPLATE_STEPS,
  type PmFieldProblem,
  type PmNext,
  type RouteLocation,
  type RoutePreview,
  type RouteRow,
  type RouteStop,
  type RouteStopView,
  routeAssetLabel,
  routeDayText,
  routeDueDay,
  routeLiveStops,
  routeStopPaused,
} from "@hum/session";
import { pmStepProblemText } from "./pm-contents-model.ts";
import { nextText, problemText } from "./pms-copy.ts";
import type { RouteDraftStop, RouteProblem } from "./routes-model.ts";

// The words a route's rows, page and builder share (#522).

/** `Packaging › Line 3`. */
export function routePathText(location: RouteLocation | null): string {
  return location?.path.join(" › ") ?? t("web.pms.notSet");
}

export function checkpointsText(count: number): string {
  return t("web.routes.checkpointCount", { count });
}

/** `Packaging › Line 3 · 8 checkpoints`. */
export function routePlaceText(pm: RouteRow): string {
  return t("web.routes.placeLine", {
    location: routePathText(pm.location),
    checkpoints: checkpointsText(routeLiveStops(pm).length),
  });
}

export function routeNextText(next: PmNext, today: string): string {
  if (next.kind === "date") return routeDayText(next.due_on);
  if (next.kind === "not_scheduled") return t("web.routes.noNextDue");
  return nextText(next, today);
}

/** `In 2 days · every Monday`. */
export function routeDueDayText(
  due_on: string,
  pm: RouteRow,
  today: string,
): string {
  const { in_days: days, weekday } = routeDueDay(due_on, pm, today);
  const when =
    days === 0
      ? t("web.routes.today")
      : days > 0
        ? t("web.routes.inDays", { count: days })
        : t("web.routes.daysAgo", { count: -days });
  return weekday
    ? `${when} · ${t("web.routes.everyWeekday", { weekday })}`
    : when;
}

/** `4 steps · 1 reading, Run hours`; the names only once they are known. */
export function stopWorkText(
  stop: Pick<RouteStop, "checklist" | "readings">,
  meters: readonly string[] = [],
): string {
  const steps = stop.checklist.length;
  const readings = stop.readings.length;
  const said = t("web.routes.readings", { count: readings });
  return (
    [
      steps > 0 && t("web.routes.steps", { count: steps }),
      readings > 0 &&
        (meters.length > 0
          ? t("web.routes.readingsNamed", {
              readings: said,
              meters: meters.join(", "),
            })
          : said),
    ]
      .filter(Boolean)
      .join(" · ") || t("web.routes.noWork")
  );
}

/** A stop's second line: its work, or why it is left out. */
export function stopText(
  stop: Pick<RouteStopView, "checklist" | "readings" | "asset_state">,
  meters?: readonly string[],
): string {
  if (!routeStopPaused(stop) || !stop.asset_state)
    return stopWorkText(stop, meters);
  return `${stopWorkText(stop)} · ${t("web.routes.assetIs", {
    state: assetStateLabels[stop.asset_state],
  })}`;
}

/** `Air Compressor AC-2`. */
export function stopLabel(
  stop: Pick<RouteStopView, "asset_name" | "asset_code">,
): string {
  return routeAssetLabel(stop) ?? t("web.routes.unnamedAsset");
}

/** `4 steps and 1 reading`, for a checkpoint that has any. */
export function stopLeavingText(
  stop: Pick<RouteStop, "checklist" | "readings">,
): string {
  const steps = t("web.routes.steps", { count: stop.checklist.length });
  const readings = t("web.routes.readings", { count: stop.readings.length });
  if (stop.readings.length === 0) return steps;
  if (stop.checklist.length === 0) return readings;
  return t("web.routes.stepsAndReadings", { steps, readings });
}

/** A checkpoint row of the builder: `2 steps · Left out · asset paused`. */
export function builderStopText(stop: RouteDraftStop): string {
  const work = stopWorkText(stop);
  return routeStopPaused(stop) ? `${work} · ${t("web.routes.leftOut")}` : work;
}

/** When the previewed work orders open, as a clause. */
export function routeOpensText(
  opens: Extract<RoutePreview, { kind: "ready" }>["opens"],
): string {
  if (opens.kind === "due_day") return t("web.routes.opensOnDueDay");
  if (opens.kind === "weekday")
    return t("web.routes.opensWeekday", { weekday: opens.weekday });
  return t("web.routes.opensDays", { count: opens.days });
}

/** What to say at a field, or at a checkpoint, that can't be saved. */
export function routeProblemText(
  { field, problem, index, item }: RouteProblem,
  stops: readonly RouteDraftStop[],
): string {
  if (field === "location_id") return t("web.routes.problem.location");
  if (field === "title")
    return problem === "too_long"
      ? t("web.routes.problem.nameLong")
      : t("web.routes.problem.name");
  if (field === "lead_days" && problem === "lead_not_shorter")
    return t("web.routes.problem.lead");
  if (field !== "checkpoints") {
    if (field === "sub_type_id" || field === "default_crew_id")
      return t("web.pms.problem.field");
    return (
      problemText(field, problem as PmFieldProblem, null) ??
      t("web.pms.problem.field")
    );
  }
  const stop = index === undefined ? undefined : stops[index];
  if (!stop) {
    if (problem === "too_many_stops")
      return t("web.routes.problem.tooManyStops", { max: MAX_ROUTE_STOPS });
    if (problem === "too_many_steps")
      return t("web.routes.problem.tooManySteps", { max: MAX_TEMPLATE_STEPS });
    return stops.length === 0
      ? t("web.routes.problem.noStops")
      : t("web.routes.problem.checkpoints");
  }
  const asset = stopLabel(stop);
  switch (problem) {
    case "asset_retired":
      return t("web.routes.problem.assetRetired", { asset });
    case "asset_not_found":
    case "asset_outside_location":
      return t("web.routes.problem.assetOutside", { asset });
    case "meter_not_on_asset":
      return t("web.routes.problem.meterGone", { asset });
    default:
      return t("web.routes.problem.step", {
        asset,
        number: (item ?? 0) + 1,
        problem: pmStepProblemText(problem),
      });
  }
}

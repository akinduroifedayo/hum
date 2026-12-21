import { t } from "@hum/i18n/session";
import type { AssetType } from "./asset-types.ts";
import { defaultPmStepsLine, defaultPmText } from "./default-pm-text.ts";
import { intervalDay } from "./pm-interval-proposal.ts";
import type { PmDueRow, PmDueView } from "./pm-meter-view.ts";
import type { PmSwitchMove } from "./pm-state-controls.ts";
import { type PmRow, pmNotSwitchedOnYet } from "./pms.ts";
import { dayLabel, dayWithYear } from "./schedule.ts";

export interface AssetPms<P extends PmRow = PmRow> {
  /** Copies in the type's order, then the asset's other PMs as given. */
  rows: P[];
  /** Not switched off. */
  on: number;
  off: number;
  /** The type the copies came from, while one of them was never switched on. */
  copiedFrom: { id: string; name: string } | null;
  /** Every PM is a new copy of the same defaults. The list can explain their shared source once. */
  sharedSource: string | null;
  /** A copy came from a type that carries the frequent-check note. */
  frequentCheck: boolean;
}

export function assetPms<P extends PmRow>(
  pms: readonly P[],
  assetId: string,
  types: readonly Pick<AssetType, "id" | "name" | "frequentCheck">[],
): AssetPms<P> {
  const mine = pms.filter((pm) => pm.asset_id === assetId);
  const copies = mine
    .filter((pm) => pm.copied_from_type_id)
    .sort(
      (a, b) =>
        (a.copied_position ?? Number.MAX_SAFE_INTEGER) -
        (b.copied_position ?? Number.MAX_SAFE_INTEGER),
    );
  const others = mine.filter((pm) => !pm.copied_from_type_id);
  const fresh = copies.find(pmNotSwitchedOnYet);
  const typeOf = (id: string | null | undefined) =>
    types.find((type) => type.id === id);
  const freshId = fresh?.copied_from_type_id;
  const freshName =
    fresh?.copied_from_type_name ?? typeOf(freshId)?.name ?? null;
  const off = mine.filter((pm) => pm.switched_off).length;
  return {
    rows: [...copies, ...others],
    on: mine.length - off,
    off,
    copiedFrom: freshId && freshName ? { id: freshId, name: freshName } : null,
    sharedSource:
      freshId &&
      freshName &&
      mine.every(
        (pm) => pm.copied_from_type_id === freshId && pmNotSwitchedOnYet(pm),
      )
        ? t("session.pm-state.copied", { type: freshName })
        : null,
    frequentCheck: copies.some(
      (pm) => typeOf(pm.copied_from_type_id)?.frequentCheck === true,
    ),
  };
}

/** `Mon 14 Dec`, or `Mon 11 Jan 2027` when the day is in another year. */
function nextDueDay(iso: string, today: string): string {
  return iso.slice(0, 4) === today.slice(0, 4)
    ? dayLabel(iso)
    : dayWithYear(iso);
}

export interface AssetPmFormat {
  sharedSource?: string | null;
  /** The site's calendar day. */
  today: string;
  reading: (value: number, unit: string) => string;
}

const tidy = (n: number) => Math.round(n * 1e9) / 1e9;

const or = (point: string) => t("session.pm-meter.register.or", { point });

/** `Every 90 days`, `Every 500 hr`, `Every 90 days or 500 hr`. */
function intervalText(pm: PmRow, f: AssetPmFormat): string | null {
  const reading =
    pm.meter_interval != null && pm.meter
      ? f.reading(pm.meter_interval, pm.meter.unit)
      : null;
  if (pm.interval_days === null)
    return reading && t("session.pm-meter.asset.every", { reading });
  const days = t("session.default-pms.every", { count: pm.interval_days });
  return reading ? `${days} ${or(reading)}` : days;
}

/** The due points of a meter or combined PM, in the order the view gives. */
function duePointsText(view: PmDueView, f: AssetPmFormat): string | null {
  const day = (iso: string) =>
    intervalDay(iso, { year: iso.slice(0, 4) !== f.today.slice(0, 4) });
  const point = (row: Exclude<PmDueRow, { kind: "meter_later" }>) => {
    if (row.kind === "time") return day(row.due_on);
    const { forecast } = row;
    const when =
      forecast.kind === "date"
        ? t("session.pm-meter.preview.about", { date: day(forecast.on) })
        : forecast.kind === "zero_use"
          ? t("session.pm-meter.preview.noForecastDate")
          : t(`session.pm-meter.compact.${forecast.reason}`);
    return `${f.reading(tidy(row.due), row.meter.unit)} · ${when}`;
  };
  const [first, second] = view.rows.filter((r) => r.kind !== "meter_later");
  if (!first) return null;
  if (!second) return point(first);
  return t("session.pm-meter.asset.points", {
    first: point(first),
    second:
      second.kind === "meter" && view.outlook?.kind === "same_day"
        ? t("session.pm-meter.register.sameDay", {
            reading: f.reading(tidy(second.due), second.meter.unit),
          })
        : or(point(second)),
  });
}

/**
 * The line under a PM's title: its interval, its steps, then why it is off or
 * when it is next due. `due` is the PM's `pmDueView`, which a time-only PM
 * does not need.
 */
export function assetPmDetail(
  pm: PmRow,
  due: PmDueView | null,
  f: AssetPmFormat,
): string {
  const parts: (string | null)[] = [intervalText(pm, f)];
  if (pm.checklist) parts.push(defaultPmStepsLine(pm.checklist.length));
  if (pmNotSwitchedOnYet(pm) && !f.sharedSource) {
    const type = pm.copied_from_type_name;
    parts.push(
      type
        ? t("session.pm-state.copied", { type })
        : t("session.pm-state.notYet"),
    );
  } else if (!pm.switched_off) {
    const next = pm.meter_id
      ? due && duePointsText(due, f)
      : pm.next_due_on && nextDueDay(pm.next_due_on, f.today);
    if (next) parts.push(defaultPmText.nextDue(next));
  }
  return parts.filter(Boolean).join(" · ");
}

export function assetPmSwitchLabel(
  move: PmSwitchMove,
  pm: Pick<PmRow, "title" | "code">,
): string {
  const named = pm.code
    ? t("session.default-pms.titleAndCode", { title: pm.title, code: pm.code })
    : pm.title;
  return move === "on"
    ? t("session.default-pms.switchOnFor", { pm: named })
    : t("session.default-pms.switchOffFor", { pm: named });
}

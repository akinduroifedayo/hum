import { t } from "@hum/i18n/session";
import type { AssetType } from "./asset-types.ts";
import { defaultPmStepsLine, defaultPmText } from "./default-pm-text.ts";
import type { PmSwitchMove } from "./pm-state-controls.ts";
import { type PmRow, pmNotSwitchedOnYet } from "./pms.ts";

export interface AssetPms<P extends PmRow = PmRow> {
  /** Copies in the type's order, then the asset's other PMs as given. */
  rows: P[];
  /** Not switched off. */
  on: number;
  off: number;
  /** The type the copies came from, while one of them was never switched on. */
  copiedFrom: { id: string; name: string } | null;
  /** A copy came from a type that carries the frequent-check note. */
  frequentCheck: boolean;
}

/** An asset's PMs section, from the site's PMs and the asset types the person can read. */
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
    frequentCheck: copies.some(
      (pm) => typeOf(pm.copied_from_type_id)?.frequentCheck === true,
    ),
  };
}

/**
 * The line under a PM's title: its days, its steps, then why it is off or
 * when it is next due. A PM with no time trigger leaves the days out. `day`
 * formats a `YYYY-MM-DD` in the app's day format.
 */
export function assetPmDetail(
  pm: PmRow,
  day: (isoDay: string) => string,
): string {
  const parts: string[] = [];
  if (pm.interval_days !== null)
    parts.push(t("session.default-pms.every", { count: pm.interval_days }));
  if (pm.checklist) parts.push(defaultPmStepsLine(pm.checklist.length));
  if (pmNotSwitchedOnYet(pm)) {
    const type = pm.copied_from_type_name;
    parts.push(
      type
        ? t("session.pm-state.copied", { type })
        : t("session.pm-state.notYet"),
    );
  } else if (!pm.switched_off && pm.next_due_on)
    parts.push(defaultPmText.nextDue(day(pm.next_due_on)));
  return parts.join(" · ");
}

/** `Switch on Quarterly roller and bearing check, PM-0232`. */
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

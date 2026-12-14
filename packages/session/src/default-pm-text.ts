import { t } from "@hum/i18n/session";
import type { DefaultPmInput } from "./asset-types.ts";

type Timed = Pick<DefaultPmInput, "interval_days" | "lead_days"> & {
  steps: readonly unknown[];
};

const every = (days: number) => t("session.default-pms.every", { count: days });

/** `6 steps`, or `No steps`. */
export function defaultPmStepsLine(steps: number): string {
  return steps === 0
    ? t("session.pm-contents.checklistNone")
    : t("session.pm-contents.checklistSteps", { count: steps });
}

/** `Every 30 days · Work order opens 3 days before it is due · 6 steps`. */
export function defaultPmTimingLine(pm: Timed): string {
  return [
    every(pm.interval_days),
    t("session.default-pms.opens", { count: pm.lead_days }),
    defaultPmStepsLine(pm.steps.length),
  ].join(" · ");
}

/** The narrow rows' line: `Every 30 days · Opens 3 days before · 6 steps`. */
export function defaultPmShortLine(pm: Timed): string {
  return [
    every(pm.interval_days),
    t("session.default-pms.opensShort", { count: pm.lead_days }),
    defaultPmStepsLine(pm.steps.length),
  ].join(" · ");
}

/** The remove confirm's line: `Every 30 days · 6 steps · Shared across Northfield Foods`. */
export function defaultPmRemoveLine(pm: Timed, organisation: string): string {
  return [
    every(pm.interval_days),
    defaultPmStepsLine(pm.steps.length),
    t("session.default-pms.sharedAcross", { organisation }),
  ].join(" · ");
}

export type DefaultPmChange = "add" | "edit" | "remove";

/**
 * The `What this changes` box. `assets` is the type's live assets across the
 * organisation; with none, the line about them is left out.
 */
export function defaultPmChanges(
  change: DefaultPmChange,
  at: { type: string; organisation: string; assets: number },
): string[] {
  const { type, organisation, assets } = at;
  const future =
    change === "add"
      ? t("session.default-pms.change.addFuture", { type })
      : change === "edit"
        ? t("session.default-pms.change.editFuture", { type })
        : t("session.default-pms.change.removeFuture", { type });
  if (assets === 0) return [future];
  const named = { type, organisation, count: assets };
  const existing =
    change === "add"
      ? t("session.default-pms.change.addExisting", named)
      : change === "edit"
        ? t("session.default-pms.change.editExisting", named)
        : t("session.default-pms.change.removeExisting", named);
  return [future, existing];
}

/** Words both apps say about a type's default PMs and an asset's copies. */
export const defaultPmText = {
  heading: () => t("session.default-pms.heading"),
  add: () => t("session.default-pms.add"),
  /** `phone` leaves out the last sentence, as drawn. */
  intro: (type: string, at: { phone: boolean }) =>
    at.phone
      ? t("session.default-pms.introPhone", { type })
      : t("session.default-pms.intro", { type }),
  startingPoints: () => t("session.default-pms.startingPoints"),
  frequentCheck: () => t("session.default-pms.frequentCheck"),
  readOnly: () => t("session.default-pms.readOnly"),
  emptyTitle: () => t("session.default-pms.emptyTitle"),
  /** Someone who can't edit reads only the first sentence. */
  emptyBody: (type: string, at: { mayEdit: boolean }) =>
    at.mayEdit
      ? t("session.default-pms.emptyBody", { type })
      : t("session.default-pms.emptyBodyReadOnly", { type }),
  foot: () => t("session.default-pms.foot"),
  /** `day` is already in the app's day format. */
  lastChanged: (day: string, by: string) =>
    t("session.default-pms.lastChanged", { day, by }),
  meterNote: () => t("session.default-pms.meterNote"),
  whatChanges: () => t("session.default-pms.whatChanges"),
  sharedAcross: (organisation: string) =>
    t("session.default-pms.sharedAcross", { organisation }),
  removeTitle: (title: string, type: string) =>
    t("session.default-pms.removeTitle", { title, type }),
  keep: () => t("session.default-pms.keep"),
  remove: () => t("session.default-pms.remove"),
  /** The asset's PMs section while a copy was never switched on. */
  assetIntro: (type: string, at: { phone: boolean }) =>
    at.phone
      ? t("session.default-pms.assetIntroPhone", { type })
      : t("session.default-pms.assetIntro", { type }),
  /** Someone who can't switch PMs reads the type page's line instead. */
  assetStartingPoints: (at: { mayBuild: boolean }) =>
    at.mayBuild
      ? t("session.default-pms.assetStartingPoints")
      : t("session.default-pms.startingPoints"),
  viewDefaults: (type: string) =>
    t("session.default-pms.viewDefaults", { type }),
  /** `1 on · 2 switched off`, then the confirm hint for those who can switch. */
  assetFoot: (on: number, off: number, at: { maySwitch: boolean }) =>
    [
      t("session.default-pms.countOn", { count: on }),
      t("session.default-pms.countOff", { count: off }),
      ...(at.maySwitch ? [t("session.default-pms.switchHint")] : []),
    ].join(" · "),
  nextDue: (day: string) => t("session.default-pms.nextDue", { day }),
  showMore: (count: number) => t("session.default-pms.showMore", { count }),
  showMoreSteps: (count: number) =>
    t("session.default-pms.showMoreSteps", { count }),
};

import { t } from "@hum/i18n/session";
import type { FirstWeekCounts, FirstWeekStep } from "./first-week.ts";
import {
  amount,
  isObject,
  isUuid,
  list,
  object,
  str,
  unreadable,
} from "./parse.ts";
import { formatLocale, intervalList } from "./pm-interval-proposal.ts";

/**
 * The first week's AI suggestion (#1500, AI rule 15). Hum works out the facts
 * and writes the words; the AI only picks one of the facts offered, or none.
 * Each fact is about one step and is a reason only when a critical asset, one
 * at Criticality A, is in it.
 */
export const firstWeekFactSteps = {
  /** Assets with no label, for `Print QR labels`. */
  assets_unlabelled: "labels",
  /** PMs an import brought in that are still off. */
  imported_pms_off: "pms",
  /** PMs copied from an asset type that nobody has switched on yet. */
  copied_pms_off: "pms",
} as const satisfies Record<string, FirstWeekStep>;
export type FirstWeekFact = keyof typeof firstWeekFactSteps;
export const firstWeekFacts = Object.keys(
  firstWeekFactSteps,
) as FirstWeekFact[];

/** The most assets named, and the most records linked, in one suggestion. */
export const FIRST_WEEK_NAMED = 3;

/** All the AI is sent: the next step, its counts and the facts, with no name, code or text a person wrote. */
export interface FirstWeekAsk {
  step: FirstWeekStep;
  counts: FirstWeekCounts[FirstWeekStep];
  facts: { fact: FirstWeekFact; total: number; critical: number }[];
}

export interface FirstWeekSuggestion {
  site_id: string;
  step: FirstWeekStep;
  fact: FirstWeekFact;
  /** The records the fact counts, and those of them on a critical asset. */
  total: number;
  critical: number;
  critical_assets: number;
  /** The first critical assets, for the words. */
  assets: { id: string; code: string; name: string }[];
  /** The first records counted, critical ones first, for the `From` links. */
  sources: { kind: "asset" | "pm"; id: string; code: string }[];
  written_at: string;
}

/**
 * The fact the AI picked. Null when it picked none, and when its answer is
 * anything but `{fact}` naming one it was offered.
 */
export function firstWeekChoice(
  answer: unknown,
  { facts }: Pick<FirstWeekAsk, "facts">,
): FirstWeekFact | null {
  if (!isObject(answer) || Object.keys(answer).length !== 1) return null;
  return facts.find(({ fact }) => fact === answer.fact)?.fact ?? null;
}

/** `12 imported PMs are still switched off, 3 on critical assets: Boiler BP-1, …` */
export function firstWeekSuggestionText({
  fact,
  total: count,
  critical: onCritical,
  critical_assets,
  assets: named,
}: FirstWeekSuggestion): string {
  const shown = new Intl.NumberFormat(formatLocale());
  const more = critical_assets - named.length;
  const assets = intervalList([
    ...named.map(({ name, code }) => `${name} ${code}`),
    ...(more > 0
      ? [t("session.first-week-suggestion.more", { more: shown.format(more) })]
      : []),
  ]);
  const values = {
    count,
    total: shown.format(count),
    critical: shown.format(onCritical),
    assets,
  };
  const one = critical_assets === 1;
  switch (fact) {
    case "assets_unlabelled":
      return t("session.first-week-suggestion.unlabelled", values);
    case "imported_pms_off":
      return one
        ? t("session.first-week-suggestion.importedOnOne", values)
        : t("session.first-week-suggestion.imported", values);
    case "copied_pms_off":
      return one
        ? t("session.first-week-suggestion.copiedOnOne", values)
        : t("session.first-week-suggestion.copied", values);
  }
}

const count = (value: unknown, path: string): number => {
  const given = amount(value, path);
  return Number.isInteger(given) && given > 0 ? given : unreadable(path);
};

const recordOf = (value: unknown, path: string) => {
  const { id, code, ...rest } = object(value, path);
  return {
    id: isUuid(id) ? id : unreadable(`${path}.id`),
    code: str(code, `${path}.code`),
    rest,
  };
};

/** `{suggestion}` from Hum, where null means nothing is worth saying. */
export function parseFirstWeekSuggestion(
  body: unknown,
): FirstWeekSuggestion | null {
  const { suggestion } = object(body, "first_week_suggestion");
  if (suggestion === null) return null;
  const given = object(suggestion, "suggestion");
  const fact =
    firstWeekFacts.find((each) => each === given.fact) ?? unreadable("fact");
  const step = firstWeekFactSteps[fact];
  if (given.step !== step) unreadable("step");
  const total = count(given.total, "total");
  const critical = count(given.critical, "critical");
  const critical_assets = count(given.critical_assets, "critical_assets");
  const assets = list(given.assets, "assets").map((raw) => {
    const { id, code, rest } = recordOf(raw, "assets");
    return { id, code, name: str(rest.name, "assets.name") };
  });
  const kind = step === "pms" ? "pm" : "asset";
  const sources = list(given.sources, "sources").map((raw) => {
    const { id, code, rest } = recordOf(raw, "sources");
    if (rest.kind !== kind) unreadable("sources.kind");
    return { kind, id, code } as const;
  });
  if (critical > total) unreadable("critical");
  if (assets.length !== Math.min(critical_assets, FIRST_WEEK_NAMED))
    unreadable("assets");
  if (sources.length !== Math.min(total, FIRST_WEEK_NAMED))
    unreadable("sources");
  const written_at = str(given.written_at, "written_at");
  if (Number.isNaN(Date.parse(written_at))) unreadable("written_at");
  return {
    site_id: isUuid(given.site_id) ? given.site_id : unreadable("site_id"),
    step,
    fact,
    total,
    critical,
    critical_assets,
    assets,
    sources,
    written_at,
  };
}

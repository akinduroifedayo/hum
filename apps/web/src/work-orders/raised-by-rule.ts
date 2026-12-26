import { t } from "@hum/i18n/web";
import {
  type RaisedByRule,
  type RaiseMatch,
  siteClock,
  siteDay,
  siteDayTime,
} from "@hum/session";
import { readingText } from "../meters-copy.ts";

/** How many later matches show before `Show all`. */
export const MATCHES_SHOWN = 3;

export interface RaisedTexts {
  /** `by` with the rule's name apart, so it can be a way to the rules. */
  before: string;
  rule: string;
  after: string;
  /** What started it, with the limit it was past then; null for no reading. */
  reading: string | null;
  /** Each later match, newest first. */
  again: { id: string; text: string }[];
  /** How often it matched since, with the newest match. */
  spoken: string | null;
  /** When there are more than Hum sent. */
  newest: string | null;
}

/** What a work order's page says of the rule that raised it (#1502). */
export function raisedTexts(
  raised: RaisedByRule,
  timeZone: string,
  now: Date,
): RaisedTexts {
  const when = (at: string) =>
    siteDay(at, timeZone, now).kind === "today"
      ? t("web.automationRules.raised.today", { time: siteClock(at, timeZone) })
      : siteDayTime(at, timeZone);
  const { match, limits, matched_again } = raised;
  const by = t("web.automationRules.raised.by", {
    rule: raised.rule,
    author: raised.author,
  });
  const rule = `“${raised.rule}”`;
  const at = by.indexOf(rule);
  const limit = new Intl.ListFormat("en").format(
    limits.map((past) => readingText(past.limit, past.unit)),
  );
  const again = matched_again.map((later: RaiseMatch) => ({
    id: later.event_id,
    text: later.reading
      ? t("web.automationRules.raised.againAt", {
          value: readingText(later.reading.value, later.reading.unit),
          when: when(later.at),
        })
      : t("web.automationRules.raised.again", { when: when(later.at) }),
  }));
  const read = match?.reading && {
    meter: match.reading.meter,
    value: readingText(match.reading.value, match.reading.unit),
    when: when(match.at),
  };
  return {
    before: by.slice(0, at),
    rule,
    after: by.slice(at + rule.length),
    reading: read
      ? limit
        ? t("web.automationRules.raised.reading", { ...read, limit })
        : t("web.automationRules.raised.readingOnly", read)
      : null,
    again,
    spoken: again[0]
      ? t("web.automationRules.raised.count", {
          count: raised.again,
          newest: again[0].text,
        })
      : null,
    newest:
      raised.again > again.length
        ? t("web.automationRules.raised.newest", { count: again.length })
        : null,
  };
}

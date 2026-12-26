import { RULE_RUNS_AN_HOUR, type RulePreview, siteToday } from "@hum/session";

const HOUR = 3_600_000;

/**
 * Whether a rule that ran at each of `times` would have been paused, for its
 * preview's warning. It counts as `pauseIfRunningTooOften` does: the hour up to
 * a run and that run, but not one exactly an hour before.
 *
 * The hour rolls, so the number is the most matches in any one. Between hours
 * as busy it takes the newest. The day is that of the hour's last match, on
 * the site's calendar, also when the hour began the day before.
 */
export function tooOften(
  times: readonly Date[],
  timeZone: string,
): RulePreview["too_often"] {
  const sorted = times.map(Number).sort((a, b) => a - b);
  let from = 0;
  let matches = 0;
  let last = 0;
  sorted.forEach((at, i) => {
    while ((sorted[from] ?? at) <= at - HOUR) from += 1;
    const inHour = i - from + 1;
    if (inHour < matches) return;
    matches = inHour;
    last = at;
  });
  return matches > RULE_RUNS_AN_HOUR
    ? { matches, day: siteToday(new Date(last), timeZone) }
    : undefined;
}

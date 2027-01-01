import { ownHeight } from "../stay-put.ts";
import { isCovered, shows, wouldMove } from "../would-move.ts";
import { jobsThatFit } from "./work-place.ts";

const TABLE = ".wkr-table-room";

/** The height the jobs have beside a report this tall. */
export const roomFor = (report: number, page: HTMLElement | null) =>
  report - (page?.querySelector(".wkr-jobs-head")?.clientHeight ?? 0) - 44;

/**
 * Whether anything that shows, in the report or beside it, would move once the
 * figures laid out unseen take the place of those there.
 */
export function movesPage(
  page: HTMLElement,
  unseen: HTMLElement | null,
): boolean {
  const each = (root: HTMLElement | null, name: string) =>
    root?.querySelector<HTMLElement>(name) ?? null;
  // i18n-ignore: a CSS selector
  const report = each(page, ".wkr-panel > .wkr-report");
  // i18n-ignore: a CSS selector
  const now = each(page, ":scope > .wkr-page > .wkr-now");
  const [next, nextNow] = [
    each(unseen, ".wkr-report"),
    each(unseen, ".wkr-now"),
  ];
  const panel = report?.parentElement;
  // With no figures there, none can move.
  if (!now || !nextNow) return false;
  if (isCovered(page, document.querySelector(".wkr-drawer"))) return false;
  // Dates still to come have only what is true now.
  if (!report || !panel || !next)
    return wouldMove(
      page,
      [{ now, next: nextNow }],
      () => nextNow.offsetHeight - now.offsetHeight,
      ".wkr-plot",
    );
  // A table they have moved sideways is compared as it is.
  const [from, to] = [each(report, TABLE), each(next, TABLE)];
  if (from && to) to.scrollLeft = from.scrollLeft;
  // i18n-ignore: a CSS selector
  const jobs = each(panel, ":scope > .wkr-jobs");
  const beside = jobs ? ownHeight(jobs) : 0;
  // More or less room there can change how many jobs are drawn.
  const fits = (height: number) => jobsThatFit(roomFor(height, page));
  const last = jobs?.querySelectorAll("[data-record]") ?? [];
  if (
    fits(next.offsetHeight) !== fits(report.offsetHeight) &&
    shows(last[last.length - 1])
  )
    return true;
  return wouldMove(
    page,
    [
      { now: report, next },
      { now, next: nextNow },
    ],
    (part) =>
      part.now === report
        ? Math.max(next.offsetHeight, beside) - panel.clientHeight
        : nextNow.offsetHeight - now.offsetHeight,
    ".wkr-plot",
  );
}

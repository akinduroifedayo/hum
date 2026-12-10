import { t } from "@hum/i18n/web";
import { siteDayTime } from "@hum/session";

// Ways into a request from a work order or an asset (#764): the carry-over
// label on a work order's Activity and a decided request on its asset's.

/** The page a way in was taken from; the request view's crumb names it and `Back` returns to it. */
export interface RequestSource {
  table: "work_order" | "asset";
  recordId: string;
  /** The crumb's first word: the work order code or the asset name. */
  label: string;
}

export interface RequestWayIn {
  requestId: string;
  source: RequestSource;
}

/** One link on a page, before its screen-reader name is known. */
export interface WayInLink {
  requestId: string;
  sentAt: string;
  /** The visible words: the place for a carry-over label, the title for a decision. */
  words: string;
  kind: "carried" | "decision";
}

/**
 * Each link's screen-reader name, in the order given: the visible words, then
 * when the request was sent, with no `·` (#502) and no request text or id.
 * Two links to different requests that would still read the same get
 * `, 1 of 2` in sent order, oldest first; links to one request share a name.
 */
export function wayInNames(
  links: readonly WayInLink[],
  timeZone: string,
): string[] {
  const base = links.map((link) => {
    const time = siteDayTime(link.sentAt, timeZone);
    return link.kind === "carried"
      ? t("web.requestWaysIn.carriedName", { place: link.words, time })
      : t("web.requestWaysIn.decisionName", { title: link.words, time });
  });
  const requestsOf = new Map<string, { id: string; sentAt: string }[]>();
  links.forEach((link, i) => {
    const name = base[i] ?? "";
    const seen = requestsOf.get(name) ?? [];
    if (!seen.some((r) => r.id === link.requestId))
      seen.push({ id: link.requestId, sentAt: link.sentAt });
    requestsOf.set(name, seen);
  });
  for (const seen of requestsOf.values())
    seen.sort(
      (a, b) =>
        Date.parse(a.sentAt) - Date.parse(b.sentAt) || a.id.localeCompare(b.id),
    );
  return links.map((link, i) => {
    const name = base[i] ?? "";
    const seen = requestsOf.get(name) ?? [];
    if (seen.length < 2) return name;
    return t("web.requestWaysIn.nth", {
      name,
      index: seen.findIndex((r) => r.id === link.requestId) + 1,
      count: seen.length,
    });
  });
}

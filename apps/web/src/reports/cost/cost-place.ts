import {
  type CostPlace,
  costOpenKey,
  costOpenOf,
  openingCostPlace,
} from "@hum/session/cost-page";
import {
  parseReportPeriod,
  type ReportPeriod,
} from "@hum/session/report-period";

// What the Cost page shows is the tab's address, so a reload, a link and Back
// bring it back (#1730).

const PAGE = "cost-report";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (text: string | null): string | null =>
  text && UUID.test(text) ? text.toLowerCase() : null;

export function costReportAddress(siteId: string, place: CostPlace): string {
  const { period, compare, asset, location, view, open, earlier } = place;
  const query = new URLSearchParams({ page: PAGE, site: siteId });
  if (period.kind === "rolling") query.set("days", String(period.days));
  else if (period.kind === "to_date") query.set("unit", period.unit);
  else {
    query.set("from", period.from);
    query.set("to", period.to);
  }
  if (!compare) query.set("compare", "none");
  if (asset) query.set("asset", asset);
  if (location) query.set("location", location);
  if (view === "change") query.set("view", view);
  if (open) query.set("open", costOpenKey(open));
  if (open && earlier) query.set("dates", "earlier");
  return `/?${query}`;
}

function periodOf(query: URLSearchParams): ReportPeriod {
  const days = query.get("days");
  const unit = query.get("unit");
  const from = query.get("from");
  try {
    if (days) return parseReportPeriod({ kind: "rolling", days: Number(days) });
    if (unit) return parseReportPeriod({ kind: "to_date", unit });
    if (from)
      return parseReportPeriod({ kind: "fixed", from, to: query.get("to") });
  } catch {
    // Dates it can't read open on the usual ones.
  }
  return openingCostPlace.period;
}

/** What is chosen on the Cost page, and the one site it is for. */
export interface CostChosen {
  readonly siteId: string;
  readonly place: CostPlace;
}

/** The choices at a site: the usual ones, unless these were made there. */
export const placeAt = (
  chosen: CostChosen | null,
  siteId: string,
): CostPlace => (chosen?.siteId === siteId ? chosen.place : openingCostPlace);

/** Another choice at a site, over what is chosen there. */
export const costChosen = (
  chosen: CostChosen | null,
  siteId: string,
  next: Partial<CostPlace>,
): CostChosen => ({ siteId, place: { ...placeAt(chosen, siteId), ...next } });

/** What an address does at the site that is open. */
export function costLanding(
  link: CostChosen,
  siteId: string,
  sites: readonly { readonly id: string }[],
): "show" | "switch" | "refuse" {
  if (link.siteId === siteId) return "show";
  return sites.some(({ id }) => id === link.siteId) ? "switch" : "refuse";
}

/** What is kept for one site, started again at any other. */
export const heldAt = <T>(
  held: { readonly siteId: string; readonly value: T } | null,
  siteId: string,
  fresh: () => T,
): { readonly siteId: string; readonly value: T } =>
  held?.siteId === siteId ? held : { siteId, value: fresh() };

/** The Cost page an address names; null for any other address. */
export function costReportLink(search: string): CostChosen | null {
  const query = new URLSearchParams(search);
  const siteId = idOf(query.get("site"));
  if (query.get("page") !== PAGE || !siteId) return null;
  const open = costOpenOf(query.get("open"));
  return {
    siteId,
    place: {
      period: periodOf(query),
      compare: query.get("compare") !== "none",
      asset: idOf(query.get("asset")),
      location: idOf(query.get("location")),
      view: query.get("view") === "change" ? "change" : "spend",
      open,
      earlier: open !== null && query.get("dates") === "earlier",
    },
  };
}

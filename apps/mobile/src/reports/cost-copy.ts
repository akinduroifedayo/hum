import { t } from "@hum/i18n/session";
import type { CostView } from "@hum/session/cost-page";

// The Cost page's own words on phones. Its figures and sentences come written
// from `@hum/session/cost-page`, the same as on the web (#1730).

export const costCopy = {
  name: t("session.cost-page.name"),
  about: t("session.cost-page.title"),
  view: t("session.cost-page.view"),
  views: [
    // i18n-ignore: a view's key
    { value: "spend", label: t("session.cost-page.spend") },
    // i18n-ignore: a view's key
    { value: "change", label: t("session.cost-page.change") },
  ] as readonly { value: CostView; label: string }[],
  byAsset: t("session.cost-page.byAsset"),
  byWorkType: t("session.cost-page.byWorkType"),
  comparison: t("session.cost-page.comparison"),
  comparePrevious: t("session.cost-page.comparePrevious"),
  compareNothing: t("session.cost-page.compareNothing"),
  asset: t("session.cost-page.filterAsset"),
  allAssets: t("session.cost-page.allAssets"),
  location: t("session.cost-page.filterLocation"),
  allLocations: t("session.cost-page.allLocations"),
  loading: t("session.cost-page.loading"),
  loadFailed: t("session.cost-page.loadFailed"),
  loadFailedBody: t("session.cost-page.loadFailedBody"),
  refreshFailed: t("session.cost-page.refreshFailed"),
  accessTitle: t("session.cost-page.accessTitle"),
  accessBody: t("session.cost-page.accessBody"),
};

export const costComparedText = (dates: string) =>
  t("session.cost-page.comparedWith", { dates });
export const costShareText = (share: string) =>
  t("session.cost-page.shareOfSpend", { share });
export const costBeforeText = (amount: string) =>
  t("session.cost-page.amountBefore", { amount });
/** `Cost, 1 to 28 Dec`, over what was opened from it. */
export const costPageDatesText = (dates: string) =>
  t("session.cost-page.pageDates", { page: costCopy.name, dates });
export const costOpenJobText = (code: string, title: string | null) =>
  title ? t("session.cost-page.openJob", { code, title }) : code;

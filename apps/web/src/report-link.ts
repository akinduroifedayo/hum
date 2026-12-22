import { t } from "@hum/i18n/web";
import type { EmailLink } from "./links.ts";
import type { createReportBuilderApi } from "./report-builder-api.ts";

export type ReportLanding =
  | { kind: "report"; siteId: string; id: string }
  | { kind: "stay"; message: string };

/**
 * Where a scheduled report's link lands, once Hum has checked again that this
 * person may open it. A missing report and a refused one read the same.
 */
export async function reportLanding(
  link: Extract<EmailLink, { kind: "report" }>,
  sites: readonly { id: string }[],
  open: ReturnType<typeof createReportBuilderApi>["open"],
): Promise<ReportLanding> {
  const gone: ReportLanding = {
    kind: "stay",
    message: t("web.reports.link.gone"),
  };
  if (!sites.some((site) => site.id === link.siteId)) return gone;
  const result = await open(link.siteId, link.id);
  if (!result.ok)
    return result.error.error === "not_found" ||
      result.error.error === "role_refused"
      ? gone
      : { kind: "stay", message: t("web.reports.link.failed") };
  return { kind: "report", siteId: link.siteId, id: result.value.id };
}

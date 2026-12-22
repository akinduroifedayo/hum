import { t } from "@hum/i18n/web";
import "../builder/report-builder.css";

function leftOutText(
  from: "delivery" | "snapshot" | "template",
  count: number,
): string {
  switch (from) {
    case "delivery":
      return t("web.report-combined.leftOut.delivery", { count });
    case "snapshot":
      return t("web.report-combined.leftOut.snapshot", { count });
    case "template":
      return t("web.report-combined.leftOut.template", { count });
  }
}

/** Says how many combined cards what the person is about to make won't hold. */
export function CombinedLeftOut({
  from,
  count,
}: {
  from: "delivery" | "snapshot" | "template";
  count: number;
}) {
  return count > 0 ? (
    <p className="rb-notice is-problem">{leftOutText(from, count)}</p>
  ) : null;
}

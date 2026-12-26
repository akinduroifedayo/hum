import { t } from "@hum/i18n/web";
import {
  backlogAssetText,
  dayWithYear,
  maintenanceCostPostingId,
  pmComplianceCycleId,
  type ReportEvidencePage,
  reliabilityEventId,
  type WordsBy,
  workOrderStatusLabels,
} from "@hum/session";
import { dayLabel, momentText } from "../../audit-model.ts";
import { formatMoney } from "../../cost-model.ts";
import { outcomeText } from "../../pms-copy.ts";
import { codeOf } from "../../work-orders-model.ts";

export interface RecordRow {
  key: string;
  title: string;
  /** The program whose words the title is. */
  by?: WordsBy | undefined;
  facts: string[];
  /** The work orders it opens; a stop may have several. */
  orders: { id: string; code: string }[];
}

const orderOf = (
  order: { id: string; code: string | null } | null,
): RecordRow["orders"] =>
  order ? [{ id: order.id, code: codeOf({ code: order.code }) }] : [];

/** One page of a figure's records as rows to read and open. */
export function recordRows(
  page: ReportEvidencePage,
  timeZone: string,
): RecordRow[] {
  switch (page.source) {
    case "backlog":
      return page.rows.map((order) => ({
        key: order.id,
        title: order.title,
        by: order.title_by,
        facts: [
          workOrderStatusLabels[order.status],
          ...(order.asset ? [backlogAssetText(order.asset)] : []),
        ],
        orders: orderOf(order),
      }));
    case "pm_compliance":
      return page.rows.map((cycle) => ({
        key: pmComplianceCycleId(cycle),
        title: `${cycle.pm.number} ${cycle.pm.name}`,
        facts: [
          backlogAssetText(cycle.asset),
          dayWithYear(cycle.on),
          outcomeText(cycle.outcome),
        ],
        orders: cycle.work_order
          ? [{ id: cycle.work_order.id, code: cycle.work_order.number }]
          : [],
      }));
    case "asset_stops":
      return page.rows.map((event) => ({
        key: reliabilityEventId(event),
        title: backlogAssetText(event.asset),
        facts: [
          momentText(event.from, timeZone),
          event.ongoing
            ? t("web.report-viewer.records.ongoing")
            : t("web.report-viewer.records.until", {
                time: momentText(event.to, timeZone),
              }),
        ],
        orders: [
          ...new Map(
            event.stops.map(({ work_order }) => [work_order.id, work_order]),
          ).values(),
        ].flatMap(orderOf),
      }));
    case "maintenance_cost":
      return page.rows.map((posting) => ({
        key: maintenanceCostPostingId(posting),
        title: posting.name,
        facts: [formatMoney(posting.amount), dayLabel(posting.at, timeZone)],
        orders: orderOf(posting.work_order),
      }));
    case "part_usage":
      return page.rows.map((movement) => ({
        key: movement.id,
        title: `${movement.part.code} ${movement.part.name}`,
        facts: [
          `${movement.quantity} ${movement.part.stock_unit}`,
          dayLabel(movement.made_at, timeZone),
        ],
        orders: orderOf(movement.work_order),
      }));
    case "unavailable":
      return [];
  }
}

import { t } from "@hum/i18n/web";
import {
  backlogAssetText,
  dayWithYear,
  maintenanceCostPostingId,
  pmComplianceCycleId,
  type ReportEvidencePage,
  reliabilityEventId,
  stopRecordTime,
  type WordsBy,
  workOrderStatusLabels,
} from "@hum/session";
import { dayLabel, momentText } from "../../audit-model.ts";
import { outcomeText } from "../../pms-copy.ts";
import { codeOf } from "../../work-orders-model.ts";
import { amountText } from "../builder/builder-words.ts";

export interface RecordRow {
  key: string;
  title: string;
  /** The program whose words the title is. */
  by?: WordsBy | undefined;
  facts: string[];
  /** The work orders it opens; a stop may have several. */
  orders: { id: string; code: string }[];
  /** The stops with no work order it can name, which open themselves (#1734). */
  stops?: RecordStop[];
}

export interface RecordStop {
  id: string;
  asset_id: string;
  stopped_at: string;
  start_uncertain?: boolean;
}

const orderOf = (
  order: { id: string; code: string | null } | null,
): RecordRow["orders"] =>
  order ? [{ id: order.id, code: codeOf({ code: order.code }) }] : [];

/** One page of a figure's records as rows to read and open. */
export function recordRows(
  page: ReportEvidencePage,
  timeZone: string,
  currency: string | null = null,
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
          stopRecordTime(
            event.stops,
            event.from,
            momentText(event.from, timeZone),
          ),
          event.ongoing
            ? t("web.report-viewer.records.ongoing")
            : t("web.report-viewer.records.until", {
                time: stopRecordTime(
                  event.stops,
                  event.to,
                  momentText(event.to, timeZone),
                ),
              }),
        ],
        orders: [
          ...new Map(
            event.stops.flatMap(({ work_order }) =>
              work_order ? [[work_order.id, work_order] as const] : [],
            ),
          ).values(),
        ].flatMap(orderOf),
        stops: event.stops.flatMap((stop) =>
          stop.work_order ? [] : [{ ...stop, asset_id: event.asset.id }],
        ),
      }));
    case "maintenance_cost":
      return page.rows.map((posting) => ({
        key: maintenanceCostPostingId(posting),
        title: posting.name,
        facts: [
          amountText(posting.no_cost ? null : Number(posting.amount), "money", {
            currency: posting.currency ?? currency,
          }),
          dayLabel(posting.at, timeZone),
        ],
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

import { t } from "@hum/i18n/web";
import {
  type BacklogOrder,
  backlogAssetText,
  backlogOrderCells,
  backlogReportCopy,
  creditedWords,
  labourEstimateText,
  type PmComplianceCycle,
  pmComplianceCycleLine,
} from "@hum/session";
import type { AuditFile } from "../../audit-api.ts";
import { pmComplianceStatusText } from "../../pm-compliance-copy.ts";
import { codeOf } from "../../work-orders-model.ts";
import { overviewDueText, overviewOpenedDayText } from "./overview-copy.ts";
import type { OverviewExport, OverviewOpenedLookup } from "./overview-model.ts";

const FORMULA = /^(?:[\t\r\n]|\s*[=+\-@])/;

/** Always quoted, and never read as a formula by a spreadsheet, as the server's `csvCell`. */
const cell = (text: string): string =>
  exactCell(FORMULA.test(text) ? `'${text}` : text);
const exactCell = (text: string): string => `"${text.replace(/"/g, '""')}"`;

/** `exact` cells are written as they are, for a file that goes back to Hum. */
export const overviewCsv = (
  rows: readonly (readonly string[])[],
  exact?: (row: number, column: number) => boolean,
): string =>
  `\uFEFF${rows
    .map(
      (row, r) =>
        `${row
          .map((text, c) => (exact?.(r, c) ? exactCell(text) : cell(text)))
          .join(",")}\r\n`,
    )
    .join("")}`;

function orderRows(
  orders: readonly BacklogOrder[],
  openedOn: OverviewOpenedLookup,
): string[][] {
  const head = [
    t("web.reports-overview.fileCode"),
    backlogReportCopy.workOrder,
    backlogReportCopy.fields.asset,
    backlogReportCopy.fields.priority,
    backlogReportCopy.fields.assignee,
    backlogReportCopy.status,
    t("web.reports-overview.opened"),
    t("web.reports-overview.fileDaysOpen"),
    t("web.reports-overview.labourColumn"),
  ];
  const rows = orders.map((order) => {
    const opened = openedOn(order.id);
    return [
      codeOf(order),
      creditedWords(order.title, order.title_by),
      order.asset ? backlogAssetText(order.asset) : "",
      ...backlogOrderCells(order, ["priority", "assignee", "status"]).map(
        ({ text }) => text,
      ),
      overviewOpenedDayText(opened),
      opened ? String(opened.days) : "",
      labourEstimateText(order),
    ];
  });
  return [head, ...rows];
}

const cycleRows = (
  cycles: readonly PmComplianceCycle[],
  timeZone: string,
): string[][] => [
  [
    t("web.pm-compliance.col.pm"),
    backlogReportCopy.fields.asset,
    t("web.reports-overview.due"),
    t("web.reports-overview.result"),
  ],
  ...cycles.map((cycle) => [
    cycle.pm.name,
    backlogAssetText(cycle.asset),
    overviewDueText(cycle),
    pmComplianceStatusText(pmComplianceCycleLine(cycle).status, timeZone),
  ]),
];

/** The rows on screen as a file, in the same order and the same words. */
export function overviewFile(
  shown: OverviewExport,
  timeZone: string,
): AuditFile {
  const open = shown.records === "open";
  const rows = open
    ? orderRows(shown.orders, shown.openedOn)
    : cycleRows(shown.cycles, timeZone);
  return {
    blob: new Blob([overviewCsv(rows)], { type: "text/csv;charset=utf-8" }),
    name: open
      ? t("web.reports-overview.fileOpen", { date: shown.day })
      : t("web.reports-overview.filePm", { date: shown.day }),
  };
}

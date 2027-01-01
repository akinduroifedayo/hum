import { t } from "@hum/i18n/server";
import {
  projectReportChart,
  REPORT_PAGE_ROWS,
  type ReportResult,
} from "@hum/session";
import type { AiGateway } from "./ai.ts";
import type { ReportSummariser } from "./report-schedules.ts";

/** One chart's figures, then its first records. No person's name is sent. */
function sourcesOf(result: ReportResult): object[] {
  const { chart } = result;
  const { unit, calculation, total, groups, gaps } = projectReportChart(result);
  const figures = {
    kind: "figures",
    title: chart.title,
    measure: chart.measure,
    unit,
    calculation,
    total,
    groups: groups.map(({ key: _, ...figure }) => figure),
    gaps,
  };
  switch (result.source) {
    case "backlog":
      return [
        figures,
        ...result.backlog.orders.slice(0, REPORT_PAGE_ROWS).map((order) => ({
          kind: "work_order",
          code: order.code,
          title: order.title,
          status: order.status,
          priority: order.priority,
          asset: order.asset?.name ?? null,
          scheduled_day: order.scheduled_day,
          estimated_hours: order.estimated_hours,
        })),
      ];
    case "pm_compliance":
      return [
        figures,
        ...result.compliance.cycles.slice(0, REPORT_PAGE_ROWS).map((cycle) => ({
          kind: "pm_cycle",
          pm: cycle.pm.number,
          name: cycle.pm.name,
          asset: cycle.asset.name,
          due_on: cycle.due_on,
          done_on: cycle.done_on,
          outcome: cycle.outcome,
        })),
      ];
    case "asset_stops": {
      const { events } = result.reliability;
      return [
        figures,
        ...events.slice(0, REPORT_PAGE_ROWS).map((event) => ({
          kind: "asset_stop",
          asset: event.asset.name,
          from: event.from,
          ...(event.stops.some(
            (stop) =>
              stop.start_uncertain &&
              Date.parse(stop.stopped_at) === Date.parse(event.from),
          ) && { stopped_before_from: true }),
          to: event.ongoing ? null : event.to,
          ongoing: event.ongoing,
          counted: event.counted,
          work_orders: event.stops.flatMap(({ work_order }) =>
            work_order ? [work_order.code] : [],
          ),
        })),
      ];
    }
    case "maintenance_cost": {
      const { currency, postings } = result.cost;
      return [
        { ...figures, currency },
        ...postings.slice(0, REPORT_PAGE_ROWS).map((posting) => ({
          kind: "charge",
          cost: posting.kind,
          item: posting.kind === "labour" ? null : posting.name,
          at: posting.at,
          amount: posting.amount,
          currency: posting.currency ?? currency,
          no_cost: posting.no_cost,
          work_order: posting.work_order?.code ?? null,
          asset: posting.assets.at(-1)?.name ?? null,
          location: posting.locations.at(-1)?.name ?? null,
          cost_centre: posting.cost_centre,
        })),
      ];
    }
    case "part_usage": {
      const { movements } = result.usage;
      return [
        figures,
        ...movements.slice(0, REPORT_PAGE_ROWS).map((movement) => ({
          kind: "part_movement",
          movement: movement.kind,
          at: movement.made_at,
          part: movement.part.name,
          code: movement.part.code,
          quantity: movement.quantity,
          stock_unit: movement.part.stock_unit,
          storeroom: movement.storeroom.name,
          work_order: movement.work_order?.code ?? null,
        })),
      ];
    }
    case "unavailable":
      return [figures];
  }
}

const numbersIn = (text: string) => text.match(/\d+(?:[.,]\d+)*/g) ?? [];

const OPENING_PUNCTUATION = /[“”"‘’'„‚«»(¿¡–—-]*/u;
const PUNCTUATED_NUMBER = /[0-9]+(?:[.,:][0-9]+)+/u;
const LETTERS_OR_DIGITS = /[\p{L}\p{M}0-9]+/u;
const WORD_PART_JOINER = /[-–—/'’]/u;
const CLOSING_PUNCTUATION = /[“”"‘’'«»).,:;!?…%–—-]*/u;

const FIRST_WORD_PART = `(?:${PUNCTUATED_NUMBER.source}|${LETTERS_OR_DIGITS.source})`;
const JOINED_WORD_PARTS = `(?:${WORD_PART_JOINER.source}${LETTERS_OR_DIGITS.source})*`;
const PROSE_WORD = new RegExp(
  `^${OPENING_PUNCTUATION.source}(?:${FIRST_WORD_PART}${JOINED_WORD_PARTS})?${CLOSING_PUNCTUATION.source}$`,
  "u",
);
const DOTTED_NUMBERS = /[0-9]\.[0-9]+\.[0-9]/;

const isPlainProse = (text: string) =>
  text
    .split(/\s+/)
    .every((word) => PROSE_WORD.test(word) && !DOTTED_NUMBERS.test(word));

/** The answer's text, or null unless it is prose whose numbers a source holds. */
function supportedAnswer(
  body: unknown,
  sources: readonly string[],
): string | null {
  if (typeof body !== "object" || body === null || !("answer" in body))
    return null;
  const { answer } = body;
  if (typeof answer !== "string" || Object.keys(body).length !== 1) return null;
  if (!isPlainProse(answer)) return null;
  const known = new Set(sources.flatMap(numbersIn));
  return numbersIn(answer).every((number) => known.has(number)) ? answer : null;
}

/**
 * Asks the site's own AI, as Ask Hum, about records the caller already cut to
 * what both people may see. Nothing is sent while AI or Ask Hum is off there.
 */
export const createReportSummariser =
  (gateway: AiGateway): ReportSummariser =>
  async ({ siteId, name, results }, signal) => {
    const sources = [
      { kind: "report", name },
      ...results.flatMap(sourcesOf),
    ].map((source) => JSON.stringify(source));
    const sent = await gateway.send(
      siteId,
      "ask_hum",
      { question: t("server.report.summaryQuestion"), sources },
      signal,
    );
    return sent.sent && sent.status >= 200 && sent.status < 300
      ? supportedAnswer(sent.body, sources)
      : null;
  };

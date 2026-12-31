// FROZEN TEST FIXTURE: how clients built from 93ab97a83 read a report answer
// and list a stop's work orders. The envelope around a reading is the same
// code then and now, so today's reads it. `ordersOf` is copied from
// apps/web/src/reports/viewer/record-rows.ts and
// apps/mobile/src/reports/custom-report-model.ts, which agree. Never bring it
// up to date.

import { parseReportEvidencePage, parseReportRun } from "@hum/session";
import {
  parseReliabilityEvent,
  parseReliabilityReading,
  type ReliabilityEvent,
  type ReliabilityReading,
} from "./report-reliability.ts";

interface Sent {
  source: string;
  reliability?: unknown;
  period?: { previous: Sent | null };
}

/** Every stop reading in a run's results, each chart's earlier period after its own. */
export function readResults(results: readonly Sent[]): ReliabilityReading[] {
  return results.flatMap((result) => [
    ...(result.source === "asset_stops"
      ? [parseReliabilityReading(result.reliability)]
      : []),
    ...(result.period?.previous ? readResults([result.period.previous]) : []),
  ]);
}

export function readRun(body: unknown): ReliabilityReading[] {
  parseReportRun(body);
  return readResults((body as { results: Sent[] | null }).results ?? []);
}

export function readPage(body: unknown): ReliabilityEvent[] {
  parseReportEvidencePage(body);
  return (body as { rows: unknown[] }).rows.map(parseReliabilityEvent);
}

const CODE_ON_UPLOAD = "Code given when it uploads";
const codeOf = (order: { code: string | null }) => order.code ?? CODE_ON_UPLOAD;
const orderOf = (order: { id: string; code: string | null } | null) =>
  order ? [{ id: order.id, code: codeOf({ code: order.code }) }] : [];

export const ordersOf = (event: ReliabilityEvent) =>
  [
    ...new Map(
      event.stops.map(({ work_order }) => [work_order.id, work_order]),
    ).values(),
  ].flatMap(orderOf);

import type { ReportExportFormat, ReportExportHandoff } from "@hum/session";
import type { KeyValueStore } from "../../device.ts";

/**
 * Where an export can be found again. Ids only: its report, figures and file
 * are asked for again each time, so lost access is always noticed.
 */
export interface KeptExport {
  readonly run: string;
  readonly id: string;
  readonly format: ReportExportFormat;
  readonly handoff: ReportExportHandoff;
  readonly handover: string | null;
  /** The run's charts the person kept out of the file. */
  readonly left_out: readonly string[];
}

const KEPT_PREFIX = "hum.report_exports.";
const MAX_KEPT = 50;

const formats: Record<ReportExportFormat, true> = {
  pdf: true,
  summary_csv: true,
  detail_csv: true,
};
const isFormat = (value: unknown): value is ReportExportFormat =>
  typeof value === "string" && Object.hasOwn(formats, value);

function keptOf(value: unknown): KeptExport[] {
  if (typeof value !== "object" || value === null) return [];
  const {
    run,
    id,
    format,
    handoff,
    handover,
    left_out = [],
  } = value as Record<string, unknown>;
  return typeof run === "string" &&
    typeof id === "string" &&
    isFormat(format) &&
    (handoff === "preview" || handoff === "download") &&
    (handover === null || typeof handover === "string") &&
    Array.isArray(left_out) &&
    left_out.every((each) => typeof each === "string")
    ? [{ run, id, format, handoff, handover, left_out }]
    : [];
}

/**
 * The exports one person started at one site in this browser. A notification
 * names only the run, and Hum has no list of a run's exports to ask for.
 */
export function createExportMemory(
  store: KeyValueStore,
  { site, person }: { site: string; person: string },
) {
  const key = `${KEPT_PREFIX}${person}/${site}`;

  function read(): KeptExport[] {
    try {
      const value: unknown = JSON.parse(store.getItem(key) ?? "[]");
      return Array.isArray(value) ? value.flatMap(keptOf) : [];
    } catch {
      return [];
    }
  }

  function write(kept: readonly KeptExport[]): void {
    try {
      store.setItem(key, JSON.stringify(kept.slice(0, MAX_KEPT)));
    } catch {
      // A browser that refuses storage still exports; it just forgets.
    }
  }

  return {
    /** A run's exports, the newest first. */
    of: (run: string) => read().filter((each) => each.run === run),
    add: (kept: KeptExport) =>
      write([kept, ...read().filter(({ id }) => id !== kept.id)]),
    drop: (id: string) => write(read().filter((each) => each.id !== id)),
    dropRun: (run: string) => write(read().filter((each) => each.run !== run)),
  };
}

export type ExportMemory = ReturnType<typeof createExportMemory>;

import {
  type ChecklistTemplate,
  checklistTemplateOf,
  type PmAiMarks,
  type PmIssuedInstruction,
  type PmMeterNote,
  type PmOutcome,
  type PmRow,
  type PmRowOpenOrder,
  type PmVersionEntry,
  type PmVersion as PmVersionRecord,
  parseLinkedProcedures,
  parsePmAiMarks,
  pmHistory,
  readPmIssuedInstructions,
  readPmMeterNote,
  readPmOutcome,
  readPmRow,
  readPmRowOpenOrder,
  readPmVersion,
  readPmVersions,
} from "@hum/session";
import { createCaller, type Fetch, humFetch, type Result } from "./api-call.ts";

/** A refusal from the PM routes; a field refusal names its field, and a step or part its problem and place. */
export interface PmError {
  error: string;
  field?: string;
  problem?: string;
  index?: number;
}

export type PmResult<T> = Result<T, PmError>;

/** The PM's current version, as the page names it. */
interface PmVersion {
  id: string | null;
  number: number;
  created_at: string | null;
  created_by_name: string | null;
}

/** `GET /pms/:id`, and what every change to the PM answers. */
export interface PmDetail {
  pm: PmRow;
  version: PmVersion | null;
  /** The work instructions the current version issues. */
  instructions: PmIssuedInstruction[];
  /** #525: which fields an approved draft left, and the procedures it linked. */
  ai_drafted: PmAiMarks | null;
  linked_procedures: string[];
  /** Newest cycle first. */
  outcomes: PmOutcome[];
  open: PmRowOpenOrder | null;
  meter_note: PmMeterNote | null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function versionOf(value: unknown): PmVersion | null {
  if (!isObject(value) || typeof value.number !== "number") return null;
  return {
    id: typeof value.id === "string" ? value.id : null,
    number: value.number,
    created_at: typeof value.created_at === "string" ? value.created_at : null,
    created_by_name:
      typeof value.created_by_name === "string" ? value.created_by_name : null,
  };
}

export function readPmDetail(body: unknown): PmDetail {
  if (!isObject(body)) throw new Error("pm");
  const pm = readPmRow(body.pm);
  if (!pm || !Array.isArray(body.outcomes)) throw new Error("pm");
  const outcomes = body.outcomes.map(readPmOutcome);
  if (outcomes.some((o) => o === null)) throw new Error("pm outcome");
  return {
    pm,
    version: versionOf(body.version),
    instructions: readPmIssuedInstructions(body.instructions),
    ai_drafted: parsePmAiMarks(body.ai_drafted),
    linked_procedures: parseLinkedProcedures(body.linked_procedures),
    outcomes: pmHistory(outcomes as PmOutcome[]),
    open:
      body.open_work_order == null
        ? null
        : readPmRowOpenOrder(body.open_work_order),
    meter_note: readPmMeterNote(body.meter_note),
  };
}

function readPmList(body: unknown): PmRow[] {
  if (!isObject(body) || !Array.isArray(body.pms)) throw new Error("pms");
  const pms = body.pms.map(readPmRow);
  if (pms.some((p) => p === null)) throw new Error("pm row");
  return pms as PmRow[];
}

function shareOf(body: unknown): number {
  const share = isObject(body) ? Number(body.pm_tolerance_share) : Number.NaN;
  if (!Number.isFinite(share)) throw new Error("pm tolerance");
  return share;
}

export type { PmVersionEntry };

export function createPmsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, (body) =>
    isObject(body) && typeof body.error === "string"
      ? {
          error: body.error,
          ...(typeof body.field === "string" && { field: body.field }),
          ...(typeof body.problem === "string" && { problem: body.problem }),
          ...(typeof body.index === "number" && { index: body.index }),
        }
      : null,
  );
  const pms = (site: string) => `/api/sites/${encodeURIComponent(site)}/pms`;
  const pm = (site: string, id: string) =>
    `${pms(site)}/${encodeURIComponent(id)}`;
  const tolerance = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/pm-tolerance`;
  return {
    list: (site: string) => call(pms(site), { method: "GET" }, readPmList),
    detail: (site: string, id: string) =>
      call(pm(site, id), { method: "GET" }, readPmDetail),
    /** Creates a PM (`id` null) or saves an edit; answers the saved PM. */
    save: (site: string, id: string | null, body: Record<string, unknown>) =>
      call(
        id ? pm(site, id) : pms(site),
        { method: id ? "PATCH" : "POST", body },
        readPmDetail,
      ),
    skip: (site: string, id: string, body: Record<string, unknown>) =>
      call(`${pm(site, id)}/skip`, { method: "POST", body }, readPmDetail),
    switchOff: (site: string, id: string, reason: string) =>
      call(
        `${pm(site, id)}/switch-off`,
        { method: "POST", body: { reason } },
        readPmDetail,
      ),
    switchOn: (site: string, id: string) =>
      call(`${pm(site, id)}/switch-on`, { method: "POST" }, readPmDetail),
    raise: (site: string, id: string) =>
      call(`${pm(site, id)}/raise`, { method: "POST" }, readPmDetail),
    /** Newest first. */
    versions: (site: string, id: string) =>
      call(`${pm(site, id)}/versions`, { method: "GET" }, (body) => {
        const list = readPmVersions(body);
        if (!list) throw new Error("pm versions");
        return list;
      }),
    version: (site: string, id: string, number: number) =>
      call(
        `${pm(site, id)}/versions/${number}`,
        { method: "GET" },
        (body): PmVersionRecord => {
          const version = readPmVersion(body);
          if (!version) throw new Error("pm version");
          return version;
        },
      ),
    /** Puts the saved version on the PM's one open, never-started order. */
    apply: (
      site: string,
      id: string,
      body: { pm_version: number; work_order_id: string },
    ) => call(`${pm(site, id)}/apply`, { method: "POST", body }, readPmDetail),
    /** Saves the PM's saved checklist as a site template. */
    saveTemplate: (site: string, id: string, name: string) =>
      call(
        `${pm(site, id)}/checklist/template`,
        { method: "POST", body: { name } },
        (body): ChecklistTemplate => {
          const template = isObject(body)
            ? checklistTemplateOf(body.template)
            : null;
          if (!template) throw new Error("template");
          return template;
        },
      ),
    tolerance: (site: string) =>
      call(tolerance(site), { method: "GET" }, shareOf),
    saveTolerance: (site: string, share: number) =>
      call(
        tolerance(site),
        { method: "PUT", body: { pm_tolerance_share: share } },
        shareOf,
      ),
  };
}

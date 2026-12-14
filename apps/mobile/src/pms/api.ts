import {
  type ChecklistTemplate,
  checklistTemplateOf,
  type PmIssuedInstruction,
  type PmMeterNote,
  type PmOutcome,
  type PmRow,
  type PmRowOpenOrder,
  type PmVersion,
  type PmVersionEntry,
  readPmIssuedInstructions,
  readPmMeterNote,
  readPmOutcome,
  readPmRow,
  readPmRowOpenOrder,
  readPmVersion,
  readPmVersionEntry,
  readPmVersions,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { type PmApiError, parsePmApiError } from "./model.ts";

/**
 * PM setup over REST (#518): a save needs a connection, so it never goes
 * through the outbox. The phone's list and page read synced rows; versions,
 * issued instructions and templates are not synced, so they come from here.
 */

type PmAnswer<T> = Answer<T, PmApiError>;

export interface PmDetail {
  pm: PmRow;
  /** The PM's newest version. */
  version: PmVersionEntry | null;
  /** The work instructions that version issues. */
  instructions: PmIssuedInstruction[];
  outcomes: PmOutcome[];
  open: PmRowOpenOrder | null;
  meter_note: PmMeterNote | null;
}

export interface PmsApi {
  detail(id: string): Promise<PmAnswer<PmDetail>>;
  create(body: Record<string, unknown>): Promise<PmAnswer<PmDetail>>;
  update(
    id: string,
    body: Record<string, unknown>,
  ): Promise<PmAnswer<PmDetail>>;
  versions(id: string): Promise<PmAnswer<PmVersionEntry[]>>;
  version(id: string, number: number): Promise<PmAnswer<PmVersion>>;
  /** Puts the saved version on the PM's one open, never-started order. */
  apply(
    id: string,
    body: { pm_version: number; work_order_id: string },
  ): Promise<PmAnswer<PmDetail>>;
  templates(): Promise<PmAnswer<ChecklistTemplate[]>>;
  /** The site default, read by anyone who may read PMs here. */
  readTolerance(): Promise<PmAnswer<number>>;
  /** The site default, Admin only (`Site settings`). */
  saveTolerance(share: number): Promise<PmAnswer<number>>;
}

function parsePmDetail(body: unknown): PmDetail {
  const raw = (body ?? {}) as Record<string, unknown>;
  const pm = readPmRow(raw.pm);
  if (!pm) throw new Error("not a PM");
  return {
    pm,
    version: readPmVersionEntry(raw.version),
    instructions: readPmIssuedInstructions(raw.instructions),
    outcomes: Array.isArray(raw.outcomes)
      ? raw.outcomes.flatMap((row) => {
          const outcome = readPmOutcome(row);
          return outcome ? [outcome] : [];
        })
      : [],
    open: readPmRowOpenOrder(raw.open_work_order),
    meter_note: readPmMeterNote(raw.meter_note),
  };
}

function parseVersions(body: unknown): PmVersionEntry[] {
  const versions = readPmVersions(body);
  if (!versions) throw new Error("not versions");
  return versions;
}

function parseVersion(body: unknown): PmVersion {
  const version = readPmVersion(body);
  if (!version) throw new Error("not a version");
  return version;
}

function parseTemplates(body: unknown): ChecklistTemplate[] {
  const rows = (body as { templates?: unknown } | null)?.templates;
  if (!Array.isArray(rows)) throw new Error("not templates");
  return rows.flatMap((row) => {
    const template = checklistTemplateOf(row);
    return template && template.retired_at === null ? [template] : [];
  });
}

function parseShare(body: unknown): number {
  const share = (body as { pm_tolerance_share?: unknown } | null)
    ?.pm_tolerance_share;
  if (typeof share !== "number") throw new Error("not a share");
  return share;
}

export function pmsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): PmsApi {
  const call = apiCaller(baseUrl, parsePmApiError, options);
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  return {
    detail: (id) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}`,
        { method: "GET", secret: true, token },
        parsePmDetail,
      ),
    create: (body) =>
      call(
        `${site}/pms`,
        { method: "POST", secret: true, token, body },
        parsePmDetail,
      ),
    update: (id, body) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}`,
        { method: "PATCH", secret: true, token, body },
        parsePmDetail,
      ),
    versions: (id) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}/versions`,
        { method: "GET", secret: true, token },
        parseVersions,
      ),
    version: (id, number) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}/versions/${number}`,
        { method: "GET", secret: true, token },
        parseVersion,
      ),
    apply: (id, body) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}/apply`,
        { method: "POST", secret: true, token, body },
        parsePmDetail,
      ),
    templates: () =>
      call(
        `${site}/checklist-templates`,
        { method: "GET", secret: true, token },
        parseTemplates,
      ),
    readTolerance: () =>
      call(
        `${site}/pm-tolerance`,
        { method: "GET", secret: true, token },
        parseShare,
      ),
    saveTolerance: (share) =>
      call(
        `${site}/pm-tolerance`,
        {
          method: "PUT",
          secret: true,
          token,
          body: { pm_tolerance_share: share },
        },
        parseShare,
      ),
  };
}

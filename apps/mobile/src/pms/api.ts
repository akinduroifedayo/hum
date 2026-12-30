import {
  type ChecklistTemplate,
  checklistTemplateOf,
  type IntervalProposalView,
  type PmAiMarks,
  type PmIssuedInstruction,
  type PmMeterNote,
  type PmOutcome,
  type PmRow,
  type PmRowOpenOrder,
  type PmVersion,
  type PmVersionEntry,
  parseLinkedProcedures,
  parsePmAiMarks,
  readIntervalProposalAnswer,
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
import {
  type PmApiError,
  type PmIntervalError,
  parsePmApiError,
  parsePmIntervalError,
} from "./model.ts";

/**
 * PM setup over REST (#518): a save needs a connection, so it never goes
 * through the outbox. The phone's list and page read synced rows; versions,
 * issued instructions and templates are not synced, so they come from here.
 */

type PmAnswer<T> = Answer<T, PmApiError>;

export interface PmDetail {
  install_id?: string;
  pm: PmRow;
  /** The PM's newest version. */
  version: PmVersionEntry | null;
  /** The work instructions that version issues. */
  instructions: PmIssuedInstruction[];
  outcomes: PmOutcome[];
  open: PmRowOpenOrder | null;
  meter_note: PmMeterNote | null;
  /** What Hum drafted and who decided each field (#525); null for a hand-built PM. */
  ai_drafted: PmAiMarks | null;
  /** The approved procedures linked to the PM, as document ids. */
  linked_procedures: string[];
}

export interface PmRaised {
  pm: PmRow;
  open: PmRowOpenOrder | null;
}

export interface PmIntervalWaiting {
  proposal: IntervalProposalView | null;
}

export type PmIntervalAnswer<T> = Answer<T, PmIntervalError>;

export interface PmsApi {
  list(): Promise<PmAnswer<PmRow[]>>;
  detail(id: string): Promise<PmAnswer<PmDetail>>;
  create(body: Record<string, unknown>): Promise<PmAnswer<PmDetail>>;
  update(
    id: string,
    body: Record<string, unknown>,
  ): Promise<PmAnswer<PmDetail>>;
  switchOff(id: string, reason: string): Promise<PmAnswer<PmDetail>>;
  switchOn(id: string): Promise<PmAnswer<PmDetail>>;
  raise(id: string): Promise<PmAnswer<PmRaised>>;
  versions(id: string): Promise<PmAnswer<PmVersionEntry[]>>;
  version(id: string, number: number): Promise<PmAnswer<PmVersion>>;
  /** Puts the saved version on the PM's one open, never-started order. */
  apply(
    id: string,
    body: { pm_version: number; work_order_id: string },
  ): Promise<PmAnswer<PmDetail>>;
  intervalProposal(id: string): Promise<PmAnswer<PmIntervalWaiting>>;
  approveInterval(
    id: string,
    proposalId: string,
  ): Promise<PmIntervalAnswer<PmDetail>>;
  dismissInterval(
    id: string,
    proposalId: string,
    reason: string,
  ): Promise<PmIntervalAnswer<PmIntervalWaiting>>;
  templates(): Promise<PmAnswer<ChecklistTemplate[]>>;
  /** The site default, read by anyone who may read PMs here. */
  readTolerance(): Promise<PmAnswer<number>>;
  /** The site default, Admin only (`Site settings`). */
  saveTolerance(share: number): Promise<PmAnswer<number>>;
}

// A PM still opens when its AI marks don't read: they only add notes.
function aiMarksOf(raw: unknown): PmAiMarks | null {
  try {
    return parsePmAiMarks(raw);
  } catch {
    return null;
  }
}

function linkedOf(raw: unknown): string[] {
  try {
    return parseLinkedProcedures(raw);
  } catch {
    return [];
  }
}

export function parsePmDetail(body: unknown): PmDetail {
  const raw = (body ?? {}) as Record<string, unknown>;
  const pm = readPmRow(raw.pm);
  if (!pm) throw new Error("not a PM");
  return {
    ...(typeof raw.install_id === "string" && { install_id: raw.install_id }),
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
    ai_drafted: aiMarksOf(raw.ai_drafted),
    linked_procedures: linkedOf(raw.linked_procedures),
  };
}

function parsePmRows(body: unknown): PmRow[] {
  const rows = (body as { pms?: unknown } | null)?.pms;
  if (!Array.isArray(rows)) throw new Error("not PMs");
  return rows.flatMap((row) => {
    const pm = readPmRow(row);
    return pm ? [pm] : [];
  });
}

function parsePmRaised(body: unknown): PmRaised {
  const raw = (body ?? {}) as Record<string, unknown>;
  const pm = readPmRow(raw.pm);
  if (!pm) throw new Error("not a PM");
  return { pm, open: readPmRowOpenOrder(raw.open_work_order) };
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

function parseIntervalWaiting(body: unknown): PmIntervalWaiting {
  const answer = readIntervalProposalAnswer(body);
  if (!answer) throw new Error("not an interval proposal");
  return answer;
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
  const decide = apiCaller(baseUrl, parsePmIntervalError, options);
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const interval = (id: string) =>
    `${site}/pms/${encodeURIComponent(id)}/interval-proposal`;
  return {
    list: () =>
      call(`${site}/pms`, { method: "GET", secret: true, token }, parsePmRows),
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
    switchOff: (id, reason) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}/switch-off`,
        { method: "POST", secret: true, token, body: { reason } },
        parsePmDetail,
      ),
    switchOn: (id) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}/switch-on`,
        { method: "POST", secret: true, token },
        parsePmDetail,
      ),
    raise: (id) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}/raise`,
        { method: "POST", secret: true, token },
        parsePmRaised,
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
    intervalProposal: (id) =>
      call(
        interval(id),
        { method: "GET", secret: true, token },
        parseIntervalWaiting,
      ),
    approveInterval: (id, proposalId) =>
      decide(
        `${interval(id)}/${encodeURIComponent(proposalId)}/approve`,
        // The server refuses a write that isn't JSON, so it carries an empty body.
        { method: "POST", secret: true, token, body: {} },
        parsePmDetail,
      ),
    dismissInterval: (id, proposalId, reason) =>
      decide(
        `${interval(id)}/${encodeURIComponent(proposalId)}/dismiss`,
        { method: "POST", secret: true, token, body: { reason } },
        parseIntervalWaiting,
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

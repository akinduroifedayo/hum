import {
  type ChecklistTemplate,
  checklistTemplateOf,
  type IntervalDecisionRefusal,
  type IntervalProposalView,
  intervalDecisionRefusal,
  isRoute,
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
  type RouteDetail,
  type RouteRow,
  readIntervalProposalAnswer,
  readPmIssuedInstructions,
  readPmMeterNote,
  readPmOutcome,
  readPmRow,
  readPmRowOpenOrder,
  readPmVersion,
  readPmVersions,
  readRouteDetail,
  readRouteRow,
} from "@hum/session";
import { createCaller, type Fetch, humFetch, type Result } from "./api-call.ts";

/** A refusal from the PM routes; a field refusal names its field, and a step or part its problem and place. */
export interface PmError {
  error: string;
  field?: string;
  problem?: string;
  index?: number;
  /** The step or reading at a route's stop, from 0. */
  item?: number;
}

export type PmResult<T> = Result<T, PmError>;

export type IntervalDecisionError =
  | { error: "refused"; refusal: IntervalDecisionRefusal }
  | { error: "signed_out" };

export type IntervalDecisionResult<T> = Result<T, IntervalDecisionError>;

const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];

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

/** An asset PM's detail or a route's: opening is by PM id, so only the answer says which (#522). */
export type PmAnswer = PmDetail | RouteDetail;

export function isRouteDetail(answer: PmAnswer): answer is RouteDetail {
  return "kind" in answer;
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

export function readPmAnswer(body: unknown): PmAnswer {
  if (!isObject(body) || !isRoute(body.pm)) return readPmDetail(body);
  return readRoute(body);
}

function readRoute(body: unknown): RouteDetail {
  const route = readRouteDetail(body);
  if (!route) throw new Error("route");
  return route;
}

function readRouteList(body: unknown): RouteRow[] {
  if (!isObject(body) || !Array.isArray(body.routes)) throw new Error("routes");
  const routes = body.routes.map(readRouteRow);
  if (routes.some((r) => r === null)) throw new Error("route row");
  return routes as RouteRow[];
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

function readIntervalProposal(body: unknown): IntervalProposalView | null {
  const answer = readIntervalProposalAnswer(body);
  if (!answer) throw new Error("pm interval proposal");
  return answer.proposal;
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
          ...(typeof body.item === "number" && { item: body.item }),
        }
      : null,
  );
  const decide = <T>(
    path: string,
    body: Record<string, unknown>,
    parse: (body: unknown) => T,
  ): Promise<IntervalDecisionResult<T>> => {
    let status = 0;
    const send = createCaller(
      async (input, init) => {
        const res = await fetchImpl(input, init);
        status = res.status;
        return res;
      },
      (answer): IntervalDecisionError | null => {
        const refusal = intervalDecisionRefusal(answer, status);
        if (refusal) return { error: "refused", refusal };
        return isObject(answer) && SIGNED_OUT.includes(String(answer.error))
          ? { error: "signed_out" }
          : null;
      },
    );
    return send(path, { method: "POST", body }, parse);
  };
  const pms = (site: string) => `/api/sites/${encodeURIComponent(site)}/pms`;
  const routes = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/routes`;
  const pm = (site: string, id: string) =>
    `${pms(site)}/${encodeURIComponent(id)}`;
  const proposal = (site: string, id: string, proposalId: string) =>
    `${pm(site, id)}/interval-proposal/${encodeURIComponent(proposalId)}`;
  const tolerance = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/pm-tolerance`;
  return {
    list: (site: string) => call(pms(site), { method: "GET" }, readPmList),
    detail: (site: string, id: string) =>
      call(pm(site, id), { method: "GET" }, readPmAnswer),
    routes: (site: string) =>
      call(routes(site), { method: "GET" }, readRouteList),
    /** Creates a route (`id` null) or saves an edit; answers the saved route. */
    saveRoute: (
      site: string,
      id: string | null,
      body: Record<string, unknown>,
    ) =>
      call(
        id ? `${routes(site)}/${encodeURIComponent(id)}` : routes(site),
        { method: id ? "PATCH" : "POST", body },
        readRoute,
      ),
    /** Creates a PM (`id` null) or saves an edit; answers the saved PM. */
    save: (site: string, id: string | null, body: Record<string, unknown>) =>
      call(
        id ? pm(site, id) : pms(site),
        { method: id ? "PATCH" : "POST", body },
        readPmDetail,
      ),
    skip: (site: string, id: string, body: Record<string, unknown>) =>
      call(`${pm(site, id)}/skip`, { method: "POST", body }, readPmAnswer),
    switchOff: (site: string, id: string, reason: string) =>
      call(
        `${pm(site, id)}/switch-off`,
        { method: "POST", body: { reason } },
        readPmAnswer,
      ),
    switchOn: (site: string, id: string) =>
      call(`${pm(site, id)}/switch-on`, { method: "POST" }, readPmAnswer),
    raise: (site: string, id: string) =>
      call(`${pm(site, id)}/raise`, { method: "POST" }, readPmAnswer),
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
    ) => call(`${pm(site, id)}/apply`, { method: "POST", body }, readPmAnswer),
    /** #526: Hum's waiting proposal for the PM's interval, or null. */
    intervalProposal: (site: string, id: string) =>
      call(
        `${pm(site, id)}/interval-proposal`,
        { method: "GET" },
        readIntervalProposal,
      ),
    approveInterval: (site: string, id: string, proposalId: string) =>
      decide(`${proposal(site, id, proposalId)}/approve`, {}, readPmDetail),
    dismissInterval: (
      site: string,
      id: string,
      proposalId: string,
      reason: string,
    ) =>
      decide(
        `${proposal(site, id, proposalId)}/dismiss`,
        { reason },
        (body) => {
          readIntervalProposal(body);
          return null;
        },
      ),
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

import { t } from "@hum/i18n/web";
import {
  approvePreview,
  type CriticalityAnswers,
  isLocked,
  MAX_TRIAGE_REASON_LENGTH,
  type MainPhoto,
  type Priority,
  type PrioritySetting,
  type SiteRequest,
  siteClock,
  siteDayTime,
  targetText,
  titleProblem,
  triageReasonProblem,
  type Urgency,
  urgencyLabels,
  type WorkOrder,
  type WorkType,
} from "@hum/session";
import type { TriageFailure, TriageResult } from "./triage-api.ts";
import { triageCopy as words } from "./triage-copy.ts";

/**
 * The web's triage workbench (#168, DESIGN.md "Request Triage (#147)", pick
 * A): plain logic, no browser. The web never queues: every decision needs a
 * connection, and a typed reason stays in its box while there is none.
 */

export interface TriageAsset {
  id: string;
  name: string;
  code: string | null;
  location_id: string;
  criticality: CriticalityAnswers | null;
  asset_type_id?: string | null;
  main_photo?: MainPhoto | null;
}

export interface TriagePlace {
  id: string;
  name: string;
  path?: string;
}

/** `M-304`: what a request is named by, its asset's code, or its place's name. */
export function placeName(
  request: Pick<SiteRequest, "asset_id" | "location_id">,
  assets: ReadonlyMap<string, TriageAsset>,
  places: ReadonlyMap<string, TriagePlace>,
): string {
  const asset = request.asset_id ? assets.get(request.asset_id) : undefined;
  if (asset) return asset.code ?? asset.name;
  return places.get(request.location_id)?.name ?? "—";
}

/** `Drive Motor M-304 · AST-0304`: the row's place line. */
export function placeLine(
  request: Pick<SiteRequest, "asset_id" | "location_id">,
  assets: ReadonlyMap<string, TriageAsset>,
  places: ReadonlyMap<string, TriagePlace>,
): string {
  const asset = request.asset_id ? assets.get(request.asset_id) : undefined;
  if (asset) return [asset.name, asset.code].filter(Boolean).join(" · ");
  return places.get(request.location_id)?.name ?? "—";
}

/** `M-304 · 07:38`: requests have no code (`147` "Requester state words"). */
export function requestName(
  request: Pick<SiteRequest, "asset_id" | "location_id" | "created_at">,
  assets: ReadonlyMap<string, TriageAsset>,
  places: ReadonlyMap<string, TriagePlace>,
  timeZone: string,
): string {
  return `${placeName(request, assets, places)} · ${siteClock(request.created_at, timeZone)}`;
}

/** `8 min ago`, `3 h ago`, `2 d ago`. */
export function ago(from: string, now: Date): string {
  const minutes = Math.max(
    0,
    Math.floor((now.getTime() - Date.parse(from)) / 60_000),
  );
  if (minutes < 1) return t("web.triage-model.ago");
  if (minutes < 60) return t("web.triage-model.ago.2", { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t("web.triage-model.ago.3", { hours });
  return t("web.triage-model.ago.4", { floor: Math.floor(hours / 24) });
}

/** `22 h`: the age of the oldest request in a group. */
export function age(from: string, now: Date): string {
  return ago(from, now).replace(" ago", "");
}

/** Requests matching a search: their place's name or code, or their words. */
export function searchRequests<R extends SiteRequest>(
  requests: readonly R[],
  query: string,
  assets: ReadonlyMap<string, TriageAsset>,
  places: ReadonlyMap<string, TriagePlace>,
): R[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...requests];
  return requests.filter((r) =>
    [placeLine(r, assets, places), r.description]
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
}

const open = (w: WorkOrder) => !isLocked(w.status);

/** Open work on the request's asset, highest priority first. */
export function openWorkOn(
  orders: readonly WorkOrder[],
  assetId: string | null,
): WorkOrder[] {
  if (!assetId) return [];
  return orders
    .filter((w) => w.asset_id === assetId && open(w))
    .sort(
      (a, b) =>
        a.priority - b.priority || a.created_at.localeCompare(b.created_at),
    );
}

/** Imported work was raised on the old system's day; "" when its file gave none. */
const raisedAt = (w: WorkOrder) =>
  w.imported ? (w.imported.created_on ?? "") : w.created_at;

/** The asset's work in the last 90 days, newest first (the rail). */
export function historyOn(
  orders: readonly WorkOrder[],
  assetId: string | null,
  now: Date,
): WorkOrder[] {
  if (!assetId) return [];
  const since = now.getTime() - 90 * 24 * 60 * 60 * 1000;
  return orders
    .filter((w) => w.asset_id === assetId && Date.parse(raisedAt(w)) >= since)
    .sort((a, b) => raisedAt(b).localeCompare(raisedAt(a)));
}

/** Other waiting requests on the same asset (the rail). */
export function waitingOn<R extends SiteRequest>(
  waiting: readonly R[],
  request: R,
): R[] {
  if (!request.asset_id) return [];
  return waiting.filter(
    (r) => r.id !== request.id && r.asset_id === request.asset_id,
  );
}

/**
 * Where a request can merge (WO rule 3): open work orders, those on its
 * asset first, matching the search by code or title.
 */
export function mergeTargets(
  orders: readonly WorkOrder[],
  request: Pick<SiteRequest, "asset_id">,
  query: string,
): { onAsset: WorkOrder[]; others: WorkOrder[] } {
  const q = query.trim().toLowerCase();
  const matches = orders.filter(
    (w) =>
      open(w) &&
      (q === "" ||
        (w.code ?? "").toLowerCase().includes(q) ||
        w.title.toLowerCase().includes(q)),
  );
  const onAsset = matches.filter(
    (w) => request.asset_id !== null && w.asset_id === request.asset_id,
  );
  const others = matches
    .filter((w) => !onAsset.includes(w))
    .sort((a, b) => (a.code ?? "").localeCompare(b.code ?? ""));
  return { onAsset, others: q === "" ? others.slice(0, 20) : others };
}

// Approve ----------------------------------------------------------------------

export interface ApproveDraft {
  title: string;
  work_type: WorkType;
  /** With AI off, urgency starts empty and is required (`147-07`, WO rule 6). */
  urgency: Urgency | null;
}

export function approveErrors(draft: ApproveDraft): {
  title?: string;
  urgency?: string;
} {
  const out: { title?: string; urgency?: string } = {};
  const title = titleProblem(draft.title);
  if (title === "blank") out.title = words.titleBlank;
  if (title === "too_long") out.title = words.titleTooLong;
  if (draft.urgency === null) out.urgency = words.urgencyRequired;
  return out;
}

/**
 * `Priority 1 · Crit A with High urgency.` and `Finish within 4 hours, by
 * Thu 3 Dec, 11:46.`: what approving gives, before it is made.
 */
export function priorityLines(
  setting: PrioritySetting,
  criticality: CriticalityAnswers | null,
  urgency: Urgency,
  now: Date,
  timeZone: string,
): { priority: Priority; rule: string; finish: string } {
  const preview = approvePreview(setting, criticality, urgency, now);
  return {
    priority: preview.priority,
    rule: words.priorityLine(
      preview.priority,
      preview.level,
      urgencyLabels[urgency],
    ),
    finish: words.finishLine(
      targetText(setting.targets[preview.priority]),
      siteDayTime(preview.finish_by, timeZone),
    ),
  };
}

// Reject -----------------------------------------------------------------------

export function rejectError(reason: string): string | null {
  const problem = triageReasonProblem(reason);
  if (problem === "blank") return words.reasonBlank;
  if (problem === "too_long") return words.reasonTooLong;
  return null;
}

export const REASON_MAX = MAX_TRIAGE_REASON_LENGTH;

/** A starter fills the box; the person can keep editing (`147-06`). */
export function withStarter(current: string, starter: string): string {
  return current.trim() === "" ? starter : `${current.trimEnd()} ${starter}`;
}

// After a decision ---------------------------------------------------------------

/** The toast after a decision, naming what happened and the record it touched. */
export function decisionToast(result: TriageResult, place: string): string {
  const { request, work_order } = result;
  const code = work_order?.code ?? "";
  if (request.state === "approved")
    return words.approved(code, place, work_order?.priority ?? 4);
  if (request.state === "merged") return words.merged(place, code);
  return words.rejected(place);
}

/** `Lena Okafor merged this request into WO-1050 at 07:44.` (`147-11`). */
export function decidedFirstText(
  result: TriageResult,
  timeZone: string,
): string {
  const { request, work_order } = result;
  const who =
    request.decided_by_name ?? t("web.triage-model.decidedFirstText.who");
  const at = request.decided_at ? siteClock(request.decided_at, timeZone) : "";
  const code = work_order?.code ?? "";
  const what =
    request.state === "approved"
      ? words.decidedWhat.approved(code)
      : request.state === "merged"
        ? words.decidedWhat.merged(code)
        : words.decidedWhat.rejected();
  return words.decidedFirst(who, what, at);
}

/** Why a decision wasn't made, in one sentence; null for `request_decided` (its own note). */
export function failureText(failure: TriageFailure): string | null {
  switch (failure.error) {
    case "request_decided":
      return null;
    case "no_connection":
      return words.noConnection;
    case "role_refused":
      return words.roleChanged;
    case "not_found":
      return words.gone;
    case "request_work_order_locked":
    case "request_work_order_missing":
      return words.locked(t("web.triage-model.failureText"));
    case "related_request_unavailable":
      return words.relatedUnavailable;
    case "work_order_asset_retired":
      return words.retired;
    case "invalid":
      switch (failure.field) {
        case "reason":
          return rejectError("") ?? words.failed;
        default:
          return words.titleBlank;
      }
    default:
      return words.failed;
  }
}

/** Whether only Hum's suggestion filled in the value, and it is withdrawn (#1800). */
export const suggestionWithdrawn = (failure: TriageFailure): boolean =>
  failure.error === "invalid" && failure.problem === "required";

/** A refusal that means the list, or Hum's suggestion, is stale: reload it. */
export function failureReloads(failure: TriageFailure): boolean {
  return (
    suggestionWithdrawn(failure) ||
    failure.error === "request_decided" ||
    failure.error === "not_found" ||
    failure.error === "request_work_order_locked" ||
    failure.error === "request_work_order_missing" ||
    failure.error === "related_request_unavailable" ||
    failure.error === "role_refused"
  );
}

// The open form -------------------------------------------------------------------

export type TriageForm = "approve" | "merge" | "reject";

/** A decision's form and the request it was opened for. */
export interface OpenedForm {
  form: TriageForm;
  request: string;
}

/**
 * The form to show: only on the request it was opened for, and only while that
 * request waits. A list read again can decide it, or put another in its place.
 */
export function openForm(
  opened: OpenedForm | null,
  request: Pick<SiteRequest, "id" | "state"> | null,
): TriageForm | null {
  return opened && request?.state === "sent" && request.id === opened.request
    ? opened.form
    : null;
}

// Keys ---------------------------------------------------------------------------

export type TriageKey = "next" | "previous" | TriageForm | "search";

/**
 * The workbench's keys (`147`, Keyboard): never while typing in a field, and
 * the deciding keys never with no connection.
 */
export function keyAction(
  key: string,
  typing: boolean,
  online: boolean,
  modified: boolean,
): TriageKey | null {
  if (typing || modified) return null;
  switch (key.toLowerCase()) {
    case "j":
      return "next";
    case "k":
      return "previous";
    case "/":
      return "search";
    case "a":
      return online ? "approve" : null;
    case "m":
      return online ? "merge" : null;
    case "r":
      return online ? "reject" : null;
    default:
      return null;
  }
}

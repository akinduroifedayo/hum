import {
  type ImportBatch,
  type ImportError,
  type ImportFileProblem,
  type ImportPreview,
  type ImportProposalOffer,
  type ImportProposalsRead,
  type ImportProposalsRequest,
  type ImportReport,
  type ImportRequest,
  type ImportReviewed,
  type ImportReviewRead,
  type ImportReviewRequest,
  type ImportSet,
  type ImportSource,
  type ImportUndo,
  type ImportUpload,
  parseImportBatches,
  parseImportPreview,
  parseImportProposalOffer,
  parseImportProposals,
  parseImportReport,
  parseImportReview,
  parseImportSources,
  parseImportUndo,
  parseSavedMatches,
  type RunImportRequest,
  type SavedMatches,
  type SaveMatches,
} from "@hum/session";
import * as api from "./api-call.ts";

export type ImportCallError =
  | ImportError
  | { error: "signed_out" }
  | { error: "session_ended" };

function parseError(body: unknown): ImportCallError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  const { batch, column, problem, row } = body as Record<string, unknown>;
  const kind =
    "kind" in body && (body.kind === "location" || body.kind === "asset")
      ? body.kind
      : undefined;
  const from =
    "source" in body && typeof body.source === "string"
      ? { source: body.source, ...(kind ? { kind } : {}) }
      : {};
  switch (body.error) {
    case "matches_taken":
      return {
        error: "matches_taken",
        ...("name" in body && typeof body.name === "string"
          ? { name: body.name }
          : {}),
      };
    case "bad_request":
    case "not_found":
    case "role_refused":
    case "needs_identifying_column":
    case "nothing_new":
    case "proposals_mismatch":
    case "review_mismatch":
    case "id_taken":
    case "signed_out":
    case "session_ended":
      return { ...from, error: body.error };
    case "imported_without_ids":
      return typeof batch === "number"
        ? { ...from, error: body.error, batch }
        : null;
    case "identified_by_other_column":
      return typeof batch === "number" && typeof column === "number"
        ? { ...from, error: body.error, batch, column }
        : null;
    case "preview_changed":
      return "preview" in body
        ? {
            ...from,
            error: body.error,
            preview: parseImportPreview(body.preview),
          }
        : null;
    case "undo_changed":
      return "undo" in body
        ? { error: body.error, undo: parseImportUndo(body.undo) }
        : null;
    case "file":
      return typeof problem === "string"
        ? ({ ...from, error: "file", problem, row } as {
            error: "file";
          } & ImportFileProblem)
        : null;
    default:
      return null;
  }
}

export type ImportResultOf<T> = api.Result<T, ImportCallError>;

/** A refusal with what the person can do next. Without an offer they can't ask here at all. */
export type ProposalsCallError = ImportCallError & {
  offer?: ImportProposalOffer;
};

function parseProposalsError(body: unknown): ProposalsCallError | null {
  const error = parseError(body);
  return error && typeof body === "object" && body !== null && "offer" in body
    ? { ...error, offer: parseImportProposalOffer(body.offer) }
    : error;
}

export interface ImportApi {
  read(
    siteId: string,
    request: ImportUpload,
  ): Promise<ImportResultOf<ImportSource[]>>;
  matches(
    siteId: string,
    edit?: { id: string; name: string | null },
  ): Promise<ImportResultOf<SavedMatches[]>>;
  list(siteId: string): Promise<ImportResultOf<ImportBatch[]>>;
  report(siteId: string, id: string): Promise<ImportResultOf<ImportReport>>;
  preview(
    siteId: string,
    request: ImportRequest | (ImportSet & { review?: ImportReviewed }),
    signal?: AbortSignal,
  ): Promise<ImportResultOf<ImportPreview>>;
  /** Asks the site's AI what the files hold. Sent again with the same id, it asks once. */
  propose(
    siteId: string,
    request: ImportProposalsRequest,
    signal: AbortSignal,
  ): Promise<api.Result<ImportProposalsRead, ProposalsCallError>>;
  /** Asks the site's AI which way round the files' dates are. Sent again with the same id, it asks once. */
  review(
    siteId: string,
    request: ImportReviewRequest,
    signal: AbortSignal,
  ): Promise<api.Result<ImportReviewRead, ProposalsCallError>>;
  run(
    siteId: string,
    request:
      | RunImportRequest
      | (ImportSet & {
          id: string;
          digest: string;
          save?: SaveMatches[];
          /** The answered proposals the person decided on. */
          proposals?: string;
          /** What they did with the proposals about values. */
          review?: ImportReviewed;
        }),
  ): Promise<ImportResultOf<ImportReport>>;
  /** What undoing it now would do. */
  undoPlan(siteId: string, id: string): Promise<ImportResultOf<ImportUndo>>;
  /** Undoes exactly what `digest` names. */
  undo(
    siteId: string,
    id: string,
    digest: string,
  ): Promise<ImportResultOf<ImportReport>>;
}

export function createImportApi(
  fetchImpl: api.Fetch = api.humFetch,
): ImportApi {
  const call = api.createCaller(fetchImpl, parseError);
  const askAi = api.createCaller(fetchImpl, parseProposalsError);
  const at = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/imports`;
  const batch = (siteId: string, id: string) =>
    `${at(siteId)}/${encodeURIComponent(id)}`;
  return {
    read: (siteId, body) =>
      call(`${at(siteId)}/read`, { method: "POST", body }, parseImportSources),
    matches: (siteId, edit) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/import-matches`,
        edit ? { method: "POST", body: edit } : { method: "GET" },
        parseSavedMatches,
      ),
    list: (siteId) => call(at(siteId), { method: "GET" }, parseImportBatches),
    report: (siteId, id) =>
      call(batch(siteId, id), { method: "GET" }, parseImportReport),
    preview: (siteId, body, signal) =>
      call(
        `${at(siteId)}/preview`,
        { method: "POST", body, ...(signal && { signal }) },
        parseImportPreview,
      ),
    propose: (siteId, body, signal) =>
      askAi(
        `${at(siteId)}/proposals`,
        { method: "POST", body, signal },
        parseImportProposals,
      ),
    review: (siteId, body, signal) =>
      askAi(
        `${at(siteId)}/review`,
        { method: "POST", body, signal },
        parseImportReview,
      ),
    run: (siteId, body) =>
      call(at(siteId), { method: "POST", body }, parseImportReport),
    undoPlan: (siteId, id) =>
      call(`${batch(siteId, id)}/undo`, { method: "GET" }, parseImportUndo),
    undo: (siteId, id, digest) =>
      call(
        `${batch(siteId, id)}/undo`,
        { method: "POST", body: { digest } },
        parseImportReport,
      ),
  };
}

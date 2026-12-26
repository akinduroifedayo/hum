import {
  type ImportBatch,
  type ImportError,
  type ImportFileProblem,
  type ImportPreview,
  type ImportReport,
  type ImportRequest,
  parseImportBatches,
  parseImportPreview,
  parseImportReport,
  parseSavedMatches,
  type RunImportRequest,
  type SavedMatches,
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
  switch (body.error) {
    case "matches_taken":
    case "bad_request":
    case "not_found":
    case "role_refused":
    case "needs_identifying_column":
    case "nothing_new":
    case "id_taken":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    case "imported_without_ids":
      return typeof batch === "number" ? { error: body.error, batch } : null;
    case "identified_by_other_column":
      return typeof batch === "number" && typeof column === "number"
        ? { error: body.error, batch, column }
        : null;
    case "preview_changed":
      return "preview" in body
        ? { error: body.error, preview: parseImportPreview(body.preview) }
        : null;
    case "file":
      return typeof problem === "string"
        ? ({ error: "file", problem, row } as {
            error: "file";
          } & ImportFileProblem)
        : null;
    default:
      return null;
  }
}

export type ImportResultOf<T> = api.Result<T, ImportCallError>;

export interface ImportApi {
  matches(
    siteId: string,
    edit?: { id: string; name: string | null },
  ): Promise<ImportResultOf<SavedMatches[]>>;
  list(siteId: string): Promise<ImportResultOf<ImportBatch[]>>;
  report(siteId: string, id: string): Promise<ImportResultOf<ImportReport>>;
  preview(
    siteId: string,
    request: ImportRequest,
    signal?: AbortSignal,
  ): Promise<ImportResultOf<ImportPreview>>;
  run(
    siteId: string,
    request: RunImportRequest,
  ): Promise<ImportResultOf<ImportReport>>;
}

export function createImportApi(
  fetchImpl: api.Fetch = api.humFetch,
): ImportApi {
  const call = api.createCaller(fetchImpl, parseError);
  const at = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/imports`;
  return {
    matches: (siteId, edit) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/import-matches`,
        edit ? { method: "POST", body: edit } : { method: "GET" },
        parseSavedMatches,
      ),
    list: (siteId) => call(at(siteId), { method: "GET" }, parseImportBatches),
    report: (siteId, id) =>
      call(
        `${at(siteId)}/${encodeURIComponent(id)}`,
        { method: "GET" },
        parseImportReport,
      ),
    preview: (siteId, body, signal) =>
      call(
        `${at(siteId)}/preview`,
        { method: "POST", body, ...(signal && { signal }) },
        parseImportPreview,
      ),
    run: (siteId, body) =>
      call(at(siteId), { method: "POST", body }, parseImportReport),
  };
}

import {
  type ImportAskRead,
  type ImportAskRequest,
  type ImportBatch,
  type ImportError,
  type ImportFileProblem,
  type ImportFileSent,
  type ImportPreview,
  type ImportProposalOffer,
  type ImportProposalsRead,
  type ImportProposalsRequest,
  type ImportReport,
  type ImportRequest,
  type ImportSet,
  type ImportSource,
  type ImportUndo,
  type ImportUpload,
  importKinds,
  importSupplyProblems,
  parseImportAsk,
  parseImportBatches,
  parseImportFile,
  parseImportFileSent,
  parseImportPreview,
  parseImportProposalOffer,
  parseImportProposals,
  parseImportReport,
  parseImportSources,
  parseImportSourcesNeeded,
  parseImportUndo,
  parseSavedMatches,
  type RunImportRequest,
  type SavedMatches,
  type SaveMatches,
} from "@hum/session";
import * as api from "./api-call.ts";
import type { PickedFile } from "./import-supply.ts";

export type ImportCallError =
  | ImportError
  | { error: "signed_out" }
  | { error: "session_ended" };

function parseError(body: unknown): ImportCallError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  const { batch, column, heading, value, problem, row } = body as Record<
    string,
    unknown
  >;
  const kind = importKinds.find((k) => "kind" in body && body.kind === k);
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
    case "matches_changed":
      return "id" in body && typeof body.id === "string" && "set" in body
        ? {
            error: body.error,
            id: body.id,
            set:
              body.set === null
                ? null
                : (parseSavedMatches([body.set])[0] ?? null),
          }
        : null;
    case "bad_request":
    case "not_found":
    case "role_refused":
    case "needs_identifying_column":
    case "nothing_new":
    case "proposals_mismatch":
    case "id_taken":
    case "signed_out":
    case "session_ended":
      return { ...from, error: body.error };
    case "imported_without_ids":
      return typeof batch === "number"
        ? { ...from, error: body.error, batch }
        : null;
    case "no_shared_ids":
      return typeof batch === "number"
        ? { ...from, error: body.error, batch }
        : null;
    case "identified_by_other_column":
      if (typeof batch !== "number") return null;
      if (typeof column === "number")
        return { ...from, error: body.error, batch, column };
      return column === null && typeof heading === "string"
        ? { ...from, error: body.error, batch, column, heading }
        : null;
    case "sources_needed":
      return parseImportSourcesNeeded(body);
    case "identifier_unconfirmed": {
      const { previous, context } = body as Record<string, unknown>;
      if (
        context !== undefined &&
        (typeof context !== "string" || !/^[a-f0-9]{64}$/.test(context))
      )
        return null;
      return typeof batch === "number" &&
        typeof heading === "string" &&
        typeof value === "string"
        ? {
            ...from,
            error: body.error,
            batch,
            heading,
            value,
            ...(context && { context }),
            ...(previous === undefined
              ? {}
              : { previous: parseImportFile(previous, "previous") }),
          }
        : null;
    }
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
    case "attachments": {
      const known = importSupplyProblems.find((p) => p === problem);
      return known ? { error: "attachments", problem: known } : null;
    }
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

export interface MatchEdit {
  id: string;
  version: number;
  name: string | null;
}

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
    edit?: MatchEdit,
  ): Promise<ImportResultOf<SavedMatches[]>>;
  list(siteId: string): Promise<ImportResultOf<ImportBatch[]>>;
  report(siteId: string, id: string): Promise<ImportResultOf<ImportReport>>;
  preview(
    siteId: string,
    request: ImportRequest | ImportSet,
    signal?: AbortSignal,
  ): Promise<ImportResultOf<ImportPreview>>;
  /** Asks the site's AI what the files hold. Sent again with the same id, it asks once. */
  propose(
    siteId: string,
    request: ImportProposalsRequest,
    signal: AbortSignal,
  ): Promise<api.Result<ImportProposalsRead, ProposalsCallError>>;
  /** Asks about files not imported yet. Every call may ask the AI once, and none is sent again by itself. */
  ask(
    siteId: string,
    request: ImportAskRequest,
    signal: AbortSignal,
  ): Promise<ImportResultOf<ImportAskRead>>;
  /** Asks for a summary of an import that ran, as `ask` does. */
  summary(
    siteId: string,
    id: string,
    disclosure: string,
    signal: AbortSignal,
  ): Promise<ImportResultOf<ImportAskRead>>;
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
          /** The answer's id for each of `files`, in their order. */
          proposal_files?: string[];
        }),
  ): Promise<ImportResultOf<ImportReport>>;
  /** Sends one photo, document or ZIP beside the files, or with `sized` only its size. */
  attach(
    siteId: string,
    supply: string,
    file: PickedFile,
    sized: boolean,
    signal: AbortSignal,
  ): Promise<ImportResultOf<ImportFileSent>>;
  /** Takes the named files back, or without `files` all of them. */
  detach(
    siteId: string,
    supply: string,
    files?: readonly Pick<PickedFile, "path" | "zip">[],
  ): Promise<ImportResultOf<null>>;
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
    ask: (siteId, body, signal) =>
      call(
        `${at(siteId)}/ask`,
        { method: "POST", body, signal },
        parseImportAsk,
      ),
    summary: (siteId, id, disclosure, signal) =>
      call(
        `${batch(siteId, id)}/summary`,
        { method: "POST", body: { disclosure }, signal },
        parseImportAsk,
      ),
    propose: (siteId, body, signal) =>
      askAi(
        `${at(siteId)}/proposals`,
        { method: "POST", body, signal },
        parseImportProposals,
      ),
    run: (siteId, body) =>
      call(at(siteId), { method: "POST", body }, parseImportReport),
    attach: (siteId, supply, { path, zip, file }, sized, signal) =>
      call(
        `${at(siteId)}/attachments/${supply}`,
        {
          method: "PUT",
          signal,
          bytes: sized ? null : file,
          headers: {
            "x-file-name": encodeURIComponent(path),
            ...(zip && { "x-attachment-kind": "zip" }),
            ...(sized && { "x-file-size": String(file.size) }),
          },
        },
        parseImportFileSent,
      ),
    detach: (siteId, supply, files) =>
      call(
        `${at(siteId)}/attachments/${supply}/cancel`,
        // The page may be closing.
        { method: "POST", body: files ? { files } : {}, keepalive: !files },
        () => null,
      ),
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

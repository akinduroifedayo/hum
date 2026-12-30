import {
  type EmailUpdates,
  isRecordId,
  type MediaParts,
  type NewRequest,
  openedRequestOf,
  type PublicLabel,
  parseMediaParts,
  parsePublicLabel,
  parseRequestSendError,
  parseRequestSent,
  parseRequestStatus,
  parseStopEmails,
  type RequestForm,
  type RequestMatch,
  type RequestSendError,
  type RequestSent,
  type RequestStatus,
  requestMatchesOf,
  type SiteRequest,
} from "@hum/session";
import * as api from "./api-call.ts";
import {
  type Draft,
  missingParts,
  partOf,
  receivedBytes,
  requestBody,
  type SendFailure,
  type SendProgress,
  sendProblem,
  sha256Hex,
} from "./requests-model.ts";

/** Any `{ error }` the public routes answer that isn't a send refusal. */
export type PublicError = { error: string };

function parsePublicError(body: unknown): PublicError | null {
  return typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
    ? { error: body.error }
    : null;
}

/** One of the signed-in sender's refused changes on their request (#304). */
export interface RequestRefusal {
  change_id: string;
  table_name: "request" | "media";
  record_id: string;
  op: string;
  fields: { description?: string; kind?: string };
  reason: string;
  detail: string | null;
  received_at: string;
  correctable: boolean;
}

export interface RequestRefusals {
  request_id: string;
  site_id: string;
  state: "sent" | "approved" | "merged" | "rejected";
  description_version: number;
  refusals: RequestRefusal[];
}

/** A change the request page sends for its sender: a discard or a corrected resend. */
export interface RequestChange {
  table: "request" | "media";
  record_id: string;
  site_id: string;
  op: "update" | "discard";
  fields: Record<string, unknown>;
  base: Record<string, number>;
  resends?: string;
}

export type RequestReceipt =
  | { change_id: string; outcome: "applied" | "merged" | "conflict" | "late" }
  | { change_id: string; outcome: "refused"; reason: string; detail?: string };

/**
 * A label's form for a signed-in sender (#905): `requester_form` at a site
 * they may send at, `requester_paused` where requests are paused there.
 */
export type AppLabel =
  | {
      outcome: "requester_form" | "requester_paused";
      site_id: string;
      form: RequestForm;
    }
  | { outcome: "public_form" | "no_access" | "unknown" };

export function parseAppLabel(body: unknown): AppLabel | null {
  if (!isObject(body)) return null;
  switch (body.outcome) {
    case "public_form":
    case "no_access":
    case "unknown":
      return { outcome: body.outcome };
    case "requester_form":
    case "requester_paused": {
      if (!isRecordId(body.site_id)) return null;
      const label = parsePublicLabel({ outcome: "form", form: body.form });
      return label.outcome === "form"
        ? { outcome: body.outcome, site_id: body.site_id, form: label.form }
        : null;
    }
  }
  return null;
}

/**
 * Which route a request goes through: the open link's (`/api/public`), or a
 * signed-in sender's (`/api/requester`, Roles rule 7, #905), the phone's.
 */
export type SendVia = "link" | "app";

export interface RequestsApi {
  label(token: string): Promise<api.Result<PublicLabel, PublicError>>;
  send(body: NewRequest): Promise<api.Result<RequestSent, RequestSendError>>;
  /** The label's form for the signed-in person (#905). */
  appLabel(token: string): Promise<api.Result<AppLabel, PublicError>>;
  /**
   * Open requests like a staff member's draft (#1693). An error for anyone
   * else, who must see no hint that there was anything to refuse.
   */
  matches(
    token: string,
    description: string,
    draftId: string,
  ): Promise<api.Result<RequestMatch[], PublicError>>;
  /** One request at a site the person reads, for a match they opened (#1693). */
  request(
    siteId: string,
    id: string,
  ): Promise<api.Result<SiteRequest, PublicError>>;
  /** A signed-in sender's request: straight to Request Triage (#905). */
  sendApp(body: NewRequest): Promise<api.Result<RequestSent, RequestSendError>>;
  putPart(
    request: string,
    photo: string,
    index: number,
    bytes: Uint8Array,
  ): Promise<api.Result<MediaParts, PublicError>>;
  status(token: string): Promise<api.Result<RequestStatus, PublicError>>;
  stopEmails(token: string): Promise<api.Result<EmailUpdates, PublicError>>;
  /**
   * The signed-in sender's refused changes on the request (#304); an error
   * for anyone else, signed out included: the link alone shows none.
   */
  refusals(token: string): Promise<api.Result<RequestRefusals, PublicError>>;
  /** One discard or corrected resend, through `POST /api/sync/push`, as the phone sends it. */
  push(change: RequestChange): Promise<api.Result<RequestReceipt, PublicError>>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function parseRefusal(value: unknown): RequestRefusal | null {
  if (!isObject(value)) return null;
  const { change_id, table_name, record_id, op, reason } = value;
  if (
    typeof change_id !== "string" ||
    (table_name !== "request" && table_name !== "media") ||
    typeof record_id !== "string" ||
    typeof op !== "string" ||
    typeof reason !== "string"
  )
    return null;
  const fields = isObject(value.fields) ? value.fields : {};
  return {
    change_id,
    table_name,
    record_id,
    op,
    fields: {
      ...(typeof fields.description === "string"
        ? { description: fields.description }
        : {}),
      ...(typeof fields.kind === "string" ? { kind: fields.kind } : {}),
    },
    reason,
    detail: typeof value.detail === "string" ? value.detail : null,
    received_at: String(value.received_at ?? ""),
    correctable: value.correctable === true,
  };
}

export function parseRequestRefusals(body: unknown): RequestRefusals | null {
  if (!isObject(body) || !Array.isArray(body.refusals)) return null;
  const { request_id, site_id, state } = body;
  if (
    typeof request_id !== "string" ||
    typeof site_id !== "string" ||
    (state !== "sent" &&
      state !== "approved" &&
      state !== "merged" &&
      state !== "rejected")
  )
    return null;
  return {
    request_id,
    site_id,
    state,
    description_version: Number(body.description_version ?? 1),
    refusals: body.refusals.flatMap((r) => {
      const refusal = parseRefusal(r);
      return refusal ? [refusal] : [];
    }),
  };
}

/** A parse the caller turns into `server_error` when Hum's answer isn't the shape. */
function required<T>(value: T | null): T {
  // i18n-ignore: a developer's error, never shown
  if (value === null) throw new Error("unexpected answer");
  return value;
}

function parsePushReceipt(body: unknown): RequestReceipt | null {
  if (!isObject(body) || !Array.isArray(body.receipts)) return null;
  const receipt = body.receipts[0];
  if (!isObject(receipt) || typeof receipt.change_id !== "string") return null;
  if (receipt.outcome === "refused")
    return {
      change_id: receipt.change_id,
      outcome: "refused",
      reason: String(receipt.reason ?? ""),
      ...(typeof receipt.detail === "string" ? { detail: receipt.detail } : {}),
    };
  return receipt.outcome === "applied" ||
    receipt.outcome === "merged" ||
    receipt.outcome === "conflict" ||
    receipt.outcome === "late"
    ? { change_id: receipt.change_id, outcome: receipt.outcome }
    : null;
}

const enc = encodeURIComponent;

/** Where the status page reads a verified photo's JPEG. */
export function photoUrl(request: string, photo: string): string {
  return `/api/public/requests/${enc(request)}/photos/${enc(photo)}/content`;
}

export function createRequestsApi(
  fetchImpl: api.Fetch = api.humFetch,
): RequestsApi {
  const call = api.createCaller(fetchImpl, parsePublicError);
  const sendCall = api.createCaller(fetchImpl, parseRequestSendError);
  return {
    label: (token) =>
      call(
        `/api/public/labels/${enc(token)}`,
        { method: "GET" },
        parsePublicLabel,
      ),
    send: (body) =>
      sendCall(
        "/api/public/requests",
        { method: "POST", body },
        parseRequestSent,
      ),
    appLabel: (token) =>
      call(`/api/requester/labels/${enc(token)}`, { method: "GET" }, (body) =>
        required(parseAppLabel(body)),
      ),
    matches: (token, description, draftId) =>
      call(
        `/api/requester/labels/${enc(token)}/matches`,
        { method: "POST", body: { description, draft_id: draftId } },
        requestMatchesOf,
      ),
    request: (siteId, id) =>
      call(
        `/api/sites/${enc(siteId)}/requests/${enc(id)}`,
        { method: "GET" },
        openedRequestOf,
      ),
    sendApp: (body) =>
      sendCall(
        "/api/requester/requests",
        { method: "POST", body },
        parseRequestSent,
      ),
    status: (token) =>
      call(
        `/api/public/requests/${enc(token)}`,
        { method: "GET" },
        parseRequestStatus,
      ),
    stopEmails: (token) =>
      call(
        `/api/public/requests/${enc(token)}/stop-emails`,
        { method: "POST", body: {} },
        parseStopEmails,
      ),
    refusals: (token) =>
      call(
        `/api/public/requests/${enc(token)}/refusals`,
        { method: "GET" },
        (body) => required(parseRequestRefusals(body)),
      ),
    push: (change) =>
      call(
        "/api/sync/push",
        {
          method: "POST",
          body: {
            changes: [
              {
                change_id: crypto.randomUUID(),
                made_at: new Date().toISOString(),
                made_offline: false,
                ...change,
              },
            ],
          },
        },
        (body) => required(parsePushReceipt(body)),
      ),
    async putPart(request, photo, index, bytes) {
      let res: Response;
      try {
        res = await fetchImpl(
          `/api/public/requests/${enc(request)}/photos/${enc(photo)}/parts/${index}`,
          {
            method: "PUT",
            credentials: "same-origin",
            cache: "no-store",
            headers: {
              "content-type": "application/octet-stream",
              "x-hum-part-sha256": await sha256Hex(bytes),
            },
            body: bytes as Uint8Array<ArrayBuffer>,
          },
        );
      } catch {
        return { ok: false, error: { error: "no_connection" } };
      }
      const body: unknown = await res.json().catch(() => undefined);
      const parts = res.ok ? parseMediaParts(body) : null;
      if (parts) return { ok: true, value: parts };
      return {
        ok: false,
        error: (!res.ok && parsePublicError(body)) || {
          error: "server_error",
          status: res.status,
        },
      };
    },
  };
}

export type SendOutcome =
  | { ok: true; token: string }
  | ({ ok: false } & SendFailure);

/**
 * Sends a draft: the create (the same id and body answer the same request,
 * so a retry applies once), then every photo part Hum doesn't hold yet.
 * Resumes from what Hum says it holds, so a retry costs at most one part.
 * Photo parts go to the request's own routes either way.
 */
export async function sendDraft(
  requests: RequestsApi,
  draft: Draft,
  label: string,
  onProgress: (progress: SendProgress) => void,
  via: SendVia = "link",
): Promise<SendOutcome> {
  onProgress({ kind: "creating" });
  const body = requestBody(draft, label, via === "link");
  const created = await (via === "app"
    ? requests.sendApp(body)
    : requests.send(body));
  if (!created.ok) return { ok: false, ...sendProblem(created.error) };
  const { token } = created.value;
  const held = new Map(created.value.photos.map((p) => [p.id, p]));
  const total = draft.photos.reduce((sum, p) => sum + p.byte_size, 0);
  const got = new Map(
    draft.photos.map((p) => [
      p.id,
      receivedBytes(p.byte_size, p.part_size, held.get(p.id)?.received ?? []),
    ]),
  );
  const report = () => {
    if (draft.photos.length === 0) return;
    let sent = 0;
    for (const n of got.values()) sent += n;
    onProgress({
      kind: "uploading",
      photos: draft.photos.length,
      sent,
      total,
    });
  };
  report();
  for (const photo of draft.photos) {
    const state = held.get(photo.id);
    if (state?.verified_at) continue;
    const bytes = new Uint8Array(await photo.file.arrayBuffer());
    let todo = missingParts(
      photo.byte_size,
      photo.part_size,
      state?.received ?? [],
    );
    // Every part is in but the verifying reply was lost: send the last one again.
    if (todo.length === 0)
      todo = [Math.ceil(photo.byte_size / photo.part_size) - 1];
    let verified = false;
    for (const index of todo) {
      const put = await requests.putPart(
        token,
        photo.id,
        index,
        partOf(bytes, index, photo.part_size),
      );
      if (!put.ok)
        return {
          ok: false,
          problem:
            put.error.error === "no_connection"
              ? { kind: "no_connection" }
              : { kind: "server_error" },
        };
      got.set(
        photo.id,
        receivedBytes(photo.byte_size, photo.part_size, put.value.received),
      );
      verified = put.value.verified_at !== null;
      report();
    }
    if (!verified) return { ok: false, problem: { kind: "server_error" } };
  }
  return { ok: true, token };
}

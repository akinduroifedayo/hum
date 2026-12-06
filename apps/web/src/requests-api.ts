import {
  type MediaParts,
  type NewRequest,
  type PublicLabel,
  parseMediaParts,
  parsePublicLabel,
  parseRequestSendError,
  parseRequestSent,
  parseRequestStatus,
  type RequestSendError,
  type RequestSent,
  type RequestStatus,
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

export interface RequestsApi {
  label(token: string): Promise<api.Result<PublicLabel, PublicError>>;
  send(body: NewRequest): Promise<api.Result<RequestSent, RequestSendError>>;
  putPart(
    request: string,
    photo: string,
    index: number,
    bytes: Uint8Array,
  ): Promise<api.Result<MediaParts, PublicError>>;
  status(token: string): Promise<api.Result<RequestStatus, PublicError>>;
}

const enc = encodeURIComponent;

/** Where the status page reads a verified photo's JPEG. */
export function photoUrl(request: string, photo: string): string {
  return `/api/public/requests/${enc(request)}/photos/${enc(photo)}/content`;
}

export function createRequestsApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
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
    status: (token) =>
      call(
        `/api/public/requests/${enc(token)}`,
        { method: "GET" },
        parseRequestStatus,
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
 */
export async function sendDraft(
  requests: RequestsApi,
  draft: Draft,
  label: string,
  onProgress: (progress: SendProgress) => void,
): Promise<SendOutcome> {
  onProgress({ kind: "creating" });
  const created = await requests.send(requestBody(draft, label));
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

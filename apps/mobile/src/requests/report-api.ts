import {
  isRecordId,
  type LabelRef,
  labelToken,
  type NewRequest,
  parseAuthError,
  parsePublicLabel,
  parseRequestSendError,
  parseRequestSent,
  type RequestForm,
  requestMatchesOf,
} from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { humFetch } from "../auth/server.ts";

type ReportLookup =
  | {
      outcome: "requester_form" | "requester_paused";
      siteId: string;
      form: RequestForm;
    }
  | { outcome: "public_form" | "no_access" | "unknown" };

export interface RequesterReportSeed {
  origin: "qr" | "asset" | "request";
  ref: LabelRef;
  siteId: string;
  siteName: string | null;
  place: RequestForm["place"] | null;
  photoLimit: number;
  paused: boolean;
}

function reportLookupOf(body: unknown): ReportLookup {
  if (typeof body !== "object" || body === null || !("outcome" in body))
    throw new Error("Invalid request label response");
  switch (body.outcome) {
    case "public_form":
    case "no_access":
    case "unknown":
      return { outcome: body.outcome };
    case "requester_form":
    case "requester_paused": {
      if (
        !("site_id" in body) ||
        !isRecordId(body.site_id) ||
        !("form" in body)
      )
        break;
      const label = parsePublicLabel({ outcome: "form", form: body.form });
      if (label.outcome === "form") {
        return {
          outcome: body.outcome,
          siteId: body.site_id,
          form: label.form,
        };
      }
      break;
    }
  }
  throw new Error("Invalid request label response");
}

export function requesterReportApi(
  server: string,
  token: string,
  options?: ApiOptions,
) {
  const parseError = (body: unknown) =>
    parseAuthError(body) ?? parseRequestSendError(body);
  const call = apiCaller(server, parseError, options);
  return {
    label: (ref: LabelRef) =>
      call(
        `/api/requester/labels/${encodeURIComponent(labelToken(ref))}`,
        { method: "GET", secret: true, token },
        reportLookupOf,
      ),
    /** Open requests like a staff member's draft (#1693); refused for anyone else. */
    matches: (ref: LabelRef, description: string, draftId: string) =>
      call(
        `/api/requester/labels/${encodeURIComponent(labelToken(ref))}/matches`,
        {
          method: "POST",
          secret: true,
          token,
          body: { description, draft_id: draftId },
        },
        requestMatchesOf,
      ),
    send: (report: NewRequest, signal?: AbortSignal) => {
      const post = signal
        ? apiCaller(server, parseError, {
            ...options,
            fetch: (url, init) =>
              (options?.fetch ?? humFetch)(url, {
                ...init,
                signal: init.signal
                  ? AbortSignal.any([signal, init.signal])
                  : signal,
              }),
          })
        : call;
      return post(
        "/api/requester/requests",
        {
          method: "POST",
          secret: true,
          token,
          body: report,
        },
        parseRequestSent,
      );
    },
  };
}

import { AUDIT_SOURCES_HEADER } from "@hum/session";
import {
  type Answer,
  type ApiOptions,
  apiCaller,
  type Fetch,
} from "../auth/api.ts";
import {
  automaticReads,
  credentialFetch,
  devBuild,
  humFetch,
} from "../auth/server.ts";
import { auditQuery } from "./model.ts";
import {
  type AuditError,
  type AuditExport,
  type AuditFilter,
  type AuditPage,
  auditSources,
  parseAuditError,
  parseAuditExport,
  parseAuditPage,
  parseLatestExport,
} from "./types.ts";

export type AuditAnswer<T> = Answer<T, AuditError>;

/** A started export: the file at once, or a job prepared in the background. */
export type ExportStart =
  | { kind: "file"; csv: string }
  | { kind: "job"; job: AuditExport };

export interface AuditApi {
  /** One page of 50, newest first; `filter.cursor` asks for the next one. `automatic` when no person asks, so it tells them nothing. */
  page(
    filter: AuditFilter,
    automatic?: boolean,
  ): Promise<AuditAnswer<AuditPage>>;
  startExport(filter: AuditFilter): Promise<AuditAnswer<ExportStart>>;
  latestExport(): Promise<AuditAnswer<AuditExport | null>>;
  download(id: string): Promise<AuditAnswer<string>>;
}

/** The order preloads Activity for its count, even under a cover. Only the
 * visible card reports a look. Opening the separate audit trail keeps its own rules. */
export function recordActivityApi(api: AuditApi): AuditApi {
  return {
    ...api,
    page: (filter, automatic) =>
      api.page(filter, filter.table === "work_order" || automatic),
  };
}

/** A big file takes longer than a page to arrive. */
const FILE_TIMEOUT_MS = 60_000;

/**
 * The audit trail API for one site (#74). Every call carries the session
 * token in the Authorization header, never in an address, so a CSV link
 * can't be lifted from a log or a share sheet.
 */
export function auditApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): AuditApi {
  const net = options.fetch ?? humFetch;
  const fetch: Fetch = (url, init) =>
    net(url, {
      ...init,
      headers: {
        ...init.headers,
        [AUDIT_SOURCES_HEADER]: auditSources.join(","),
      },
    });
  const call = apiCaller(baseUrl, parseAuditError, { ...options, fetch });
  const callAgain = apiCaller(baseUrl, parseAuditError, {
    ...options,
    fetch: automaticReads(fetch),
  });
  const send: Fetch = credentialFetch(baseUrl, devBuild, fetch);
  const base = `/api/sites/${encodeURIComponent(siteId)}/audit`;

  /** A call whose good answer may be a CSV file rather than JSON. */
  async function fileCall<T>(
    path: string,
    init: { method: "GET" | "POST"; body?: unknown },
    json: (body: unknown) => T,
  ): Promise<AuditAnswer<{ csv: string } | { json: T }>> {
    const abort = new AbortController();
    const timer = setTimeout(
      () => abort.abort(),
      options.timeoutMs ?? FILE_TIMEOUT_MS,
    );
    try {
      const res = await send(`${baseUrl}${path}`, {
        method: init.method,
        signal: abort.signal,
        headers: {
          accept: "text/csv, application/json",
          // i18n-ignore: HTTP authorization scheme
          authorization: `Bearer ${token}`,
          ...(init.body === undefined
            ? {}
            : { "content-type": "application/json" }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
      const type = res.headers.get("content-type") ?? "";
      if (res.ok && type.includes("text/csv"))
        return { kind: "ok", value: { csv: await res.text() } };
      const body: unknown = await res.json().catch(() => undefined);
      if (res.ok) return { kind: "ok", value: { json: json(body) } };
      const error = res.status < 500 ? parseAuditError(body) : null;
      return error ? { kind: "refused", error } : { kind: "unreachable" };
    } catch {
      return { kind: "unreachable" };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    page: (filter, automatic = false) =>
      (automatic ? callAgain : call)(
        `${base}${auditQuery(filter)}`,
        { method: "GET", secret: true, token },
        parseAuditPage,
      ),
    startExport: async (filter) => {
      const { cursor: _, ...filters } = filter;
      const answer = await fileCall(
        `${base}/exports`,
        { method: "POST", body: filters },
        parseAuditExport,
      );
      if (answer.kind !== "ok") return answer;
      return {
        kind: "ok",
        value:
          "csv" in answer.value
            ? { kind: "file", csv: answer.value.csv }
            : { kind: "job", job: answer.value.json },
      };
    },
    latestExport: () =>
      call(
        `${base}/exports`,
        { method: "GET", secret: true, token },
        parseLatestExport,
      ),
    download: async (id) => {
      const answer = await fileCall(
        `${base}/exports/${encodeURIComponent(id)}`,
        { method: "GET" },
        () => null,
      );
      if (answer.kind !== "ok") return answer;
      return "csv" in answer.value
        ? { kind: "ok", value: answer.value.csv }
        : { kind: "unreachable" };
    },
  };
}
